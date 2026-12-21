import * as fs from "fs";
import * as path from "path";
import { TranscriptTurn } from "./transcriptParser";
import { estimateCostUsd, ModelPricing } from "./pricing";

/** Days of spend history kept: enough for month-to-date (up to 31 days) and the 30-day chart. */
export const HISTORY_RETENTION_DAYS = 35;

const HISTORY_FILE_NAME = "history.json";

/**
 * Bumped whenever the on-disk shape changes in a way older code can't read.
 * v4: history stores each transcript's turns (with its project and, for
 * subagent runs, the session that spawned it), so spend can be attributed by
 * the session's start day and deduplicated across resumed/forked transcripts.
 * Any older store is discarded and rebuilt from the transcripts still on disk.
 */
const HISTORY_SCHEMA_VERSION = 4;

/** Saves are throttled: a growing transcript changes the store on every poll. */
const SAVE_INTERVAL_MS = 30_000;

/** [messageId, timestamp, model, input, output, cacheWrite, cacheWrite1h, cacheRead] */
type StoredTurn = [string | null, string | null, string | null, number, number, number, number, number];

interface FileRecord {
  /** The Claude Code project directory (one per workspace folder) the transcript belongs to. */
  project: string;
  /** For a subagent transcript: the session transcript that spawned it. */
  parent: string | null;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
  turns: StoredTurn[];
}

export interface TranscriptStat {
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
  /** For a subagent transcript: the session transcript that spawned it. */
  parent?: string;
}

export interface SpendSummary {
  /** daily[YYYY-MM-DD][model] = USD, keyed by the day the owning session started. */
  daily: Record<string, Record<string, number>>;
  /** Turns on models without a price, by day; they count as $0 in `daily`. */
  unpricedByDay: Record<string, number>;
  /** USD of the turns a session owns (turns copied from a resumed parent excluded, its subagents' turns included); undefined when none could be priced. */
  sessionCost: Map<string, number | undefined>;
}

export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** The last `n` local dates, oldest first, ending today. */
export function lastNDates(n: number, now: Date = new Date()): string[] {
  const dates: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    dates.push(formatLocalDate(d));
  }
  return dates;
}

/** Every local date from the 1st of the current month through today. */
export function monthToDateDates(now: Date = new Date()): string[] {
  return lastNDates(now.getDate(), now);
}

export function sumDays(summary: SpendSummary, dates: string[]): number {
  let total = 0;
  for (const date of dates) {
    for (const cost of Object.values(summary.daily[date] ?? {})) total += cost;
  }
  return total;
}

export function modelTotals(summary: SpendSummary, dates: string[]): Array<[string, number]> {
  const totals: Record<string, number> = {};
  for (const date of dates) {
    for (const [model, cost] of Object.entries(summary.daily[date] ?? {})) {
      totals[model] = (totals[model] ?? 0) + cost;
    }
  }
  return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}

/** Unpriced turns behind everything the extension shows: today, this month and the 30-day chart. */
export function unpricedTurnCount(summary: SpendSummary, now: Date = new Date()): number {
  const shown = new Set([...monthToDateDates(now), ...lastNDates(30, now)]);
  let count = 0;
  for (const date of shown) count += summary.unpricedByDay[date] ?? 0;
  return count;
}

function toStoredTurn(turn: TranscriptTurn): StoredTurn {
  return [
    turn.messageId ?? null,
    turn.timestamp ?? null,
    turn.model ?? null,
    turn.inputTokens,
    turn.outputTokens,
    turn.cacheCreationTokens,
    turn.cacheCreation1hTokens,
    turn.cacheReadTokens,
  ];
}

function firstTimestampMs(record: FileRecord): number | undefined {
  for (const turn of record.turns) {
    const ms = turn[1] ? Date.parse(turn[1]) : NaN;
    if (!Number.isNaN(ms)) return ms;
  }
  return undefined;
}

/**
 * Spend history built from Claude Code transcripts. Records of every workspace
 * share one store, but a summary only covers the projects it is asked for, so
 * each workspace sees its own spend.
 *
 * - A turn counts once: resumed/forked sessions copy their parent's turns (same
 *   `message.id`), and each is attributed to the transcript that first
 *   contained it (earliest first turn, then oldest file).
 * - A session's whole cost belongs to the calendar day of its first own turn,
 *   subagent runs included (they count toward the session that spawned them).
 * - Records are kept per transcript (keyed by size + mtime) so only changed
 *   transcripts are ever re-read, and survive Claude Code deleting old files.
 */
export class SpendHistory {
  private records: Record<string, FileRecord> = {};
  private version = 0;
  private savedVersion = 0;
  private lastSaveMs = 0;
  private cache?: { key: string; summary: SpendSummary };

  constructor(private readonly storageDir?: string) {
    if (storageDir) this.load();
  }

  /** True when the stored record for `file` was taken from exactly this version of the file. */
  isCurrent(file: string, stat: TranscriptStat): boolean {
    const record = this.records[file];
    return !!record && record.size === stat.size && record.mtimeMs === stat.mtimeMs;
  }

  ingest(file: string, stat: TranscriptStat, turns: TranscriptTurn[]): void {
    if (this.isCurrent(file, stat)) return;
    // Project dir: the folder holding the session transcript (a subagent's parent), not the subagents/ folder.
    const sessionFile = stat.parent ?? file;
    this.records[file] = {
      project: path.dirname(sessionFile),
      parent: stat.parent ?? null,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      birthtimeMs: stat.birthtimeMs,
      turns: turns.map(toStoredTurn),
    };
    this.version++;
  }

  summary(pricing: Record<string, ModelPricing>, projects: readonly string[], now: Date = new Date()): SpendSummary {
    const key = `${this.version}|${formatLocalDate(now)}|${projects.join("\n")}|${JSON.stringify(pricing)}`;
    if (this.cache?.key === key) return this.cache.summary;
    const summary = this.aggregate(pricing, new Set(projects), now);
    this.cache = { key, summary };
    return summary;
  }

  private aggregate(pricing: Record<string, ModelPricing>, projects: ReadonlySet<string>, now: Date): SpendSummary {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - HISTORY_RETENTION_DAYS);
    const cutoffStr = formatLocalDate(cutoff);

    const summary: SpendSummary = { daily: {}, unpricedByDay: {}, sessionCost: new Map() };
    const inScope = Object.entries(this.records)
      .filter(([, record]) => projects.has(record.project))
      .map(([file, record]) => ({ file, record, first: firstTimestampMs(record) ?? record.mtimeMs }))
      .sort((a, b) => a.first - b.first || a.record.birthtimeMs - b.record.birthtimeMs || (a.file < b.file ? -1 : 1));
    const sessions = inScope.filter((f) => !f.record.parent);
    const subagents = inScope.filter((f) => f.record.parent);

    const claimed = new Set<string>();
    const claimOwnTurns = (record: FileRecord): StoredTurn[] =>
      record.turns.filter((turn) => {
        const id = turn[0];
        if (id === null) return true;
        if (claimed.has(id)) return false;
        claimed.add(id);
        return true;
      });

    const tally = new Map<string, { sum: number; priced: number; unpriced: number }>();
    const addTurns = (owner: string, day: string, turns: StoredTurn[]): void => {
      const counted = day >= cutoffStr;
      const t = tally.get(owner) ?? { sum: 0, priced: 0, unpriced: 0 };
      tally.set(owner, t);
      for (const [, , model, input, output, cacheWrite, cacheWrite1h, cacheRead] of turns) {
        const cost = estimateCostUsd(
          {
            model: model ?? undefined,
            inputTokens: input,
            outputTokens: output,
            cacheCreationTokens: cacheWrite,
            cacheCreation1hTokens: cacheWrite1h,
            cacheReadTokens: cacheRead,
          },
          pricing
        );
        if (cost === undefined) {
          // Turns with no tokens (e.g. Claude Code's synthetic error messages) have nothing to price.
          if (input + output + cacheWrite + cacheRead > 0) {
            t.unpriced++;
            if (counted) summary.unpricedByDay[day] = (summary.unpricedByDay[day] ?? 0) + 1;
          }
          continue;
        }
        t.priced++;
        t.sum += cost;
        if (counted) {
          const perModel = (summary.daily[day] ??= {});
          perModel[model!] = (perModel[model!] ?? 0) + cost;
        }
      }
    };
    const dayOf = (turns: StoredTurn[], fallbackMs: number): string =>
      formatLocalDate(new Date(firstTimestampMs({ turns } as FileRecord) ?? fallbackMs));

    const sessionDay = new Map<string, string>();
    for (const { file, record, first } of sessions) {
      const own = claimOwnTurns(record);
      const day = dayOf(own, first);
      sessionDay.set(file, day);
      addTurns(file, day, own);
    }
    for (const { file, record, first } of subagents) {
      const own = claimOwnTurns(record);
      const parent = record.parent!;
      // A subagent's spend belongs to the session that spawned it (and that session's start day).
      if (sessionDay.has(parent)) addTurns(parent, sessionDay.get(parent)!, own);
      else addTurns(file, dayOf(own, first), own);
    }

    for (const [owner, t] of tally) {
      summary.sessionCost.set(owner, t.priced === 0 && t.unpriced > 0 ? undefined : t.sum);
    }
    return summary;
  }

  /** Drops records of transcripts Claude Code has since deleted, once everything in them is past retention. */
  prune(now: Date = new Date()): void {
    const cutoffMs = now.getTime() - HISTORY_RETENTION_DAYS * 86_400_000;
    for (const [file, record] of Object.entries(this.records)) {
      if (fs.existsSync(file)) continue;
      const newest = Math.max(record.mtimeMs, ...record.turns.map((t) => (t[1] ? Date.parse(t[1]) || 0 : 0)));
      if (newest < cutoffMs) {
        delete this.records[file];
        this.version++;
      }
    }
  }

  saveIfDue(nowMs: number = Date.now()): void {
    if (nowMs - this.lastSaveMs >= SAVE_INTERVAL_MS) this.save(nowMs);
  }

  save(nowMs: number = Date.now()): void {
    if (!this.storageDir || this.version === this.savedVersion) return;
    this.lastSaveMs = nowMs;
    try {
      fs.mkdirSync(this.storageDir, { recursive: true });
      // Write-then-rename so a second VS Code window never reads a half-written file.
      const target = path.join(this.storageDir, HISTORY_FILE_NAME);
      const tmp = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: HISTORY_SCHEMA_VERSION, records: this.records }));
      fs.renameSync(tmp, target);
      this.savedVersion = this.version;
    } catch {
      // Best effort — history is a nice-to-have, not core functionality.
    }
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(path.join(this.storageDir!, HISTORY_FILE_NAME), "utf8");
      const parsed = JSON.parse(raw);
      if (parsed.version === HISTORY_SCHEMA_VERSION && parsed.records && typeof parsed.records === "object") {
        this.records = parsed.records;
      }
    } catch {
      // No store yet, or an unreadable/older one — rebuilt from the transcripts on the next scan.
    }
    this.savedVersion = this.version;
  }
}
