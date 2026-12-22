import * as fs from "fs";
import { resolveContextWindowTokens } from "./contextWindow";

export interface UsageTotals {
  model?: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  /** The part of `cacheCreationTokens` written to the 1-hour cache (priced higher than 5-minute writes). */
  cacheCreation1hTokens: number;
  cacheReadTokens: number;
  /** input + cache tokens attributed to the most recent assistant turn, used to estimate context-window usage. */
  lastTurnInputTokens: number;
  /** Context window size actually used for this transcript: the configured override, or auto-detected from `model`. */
  contextWindowTokens: number;
  /** Compaction events in this transcript (manual `/compact` plus auto-compact), from its `compact_boundary` entries. */
  compactionCount: number;
  /** The part of `compactionCount` triggered by the user running `/compact`. */
  manualCompactionCount: number;
  /** The part of `compactionCount` Claude Code triggered on its own when the context filled up. */
  autoCompactionCount: number;
  /** ISO timestamp of the most recent compaction event, if any. */
  lastCompactionTimestamp?: string;
  /** The session's title: the name the user gave it with `/rename`, else the one Claude Code generated. */
  title?: string;
}

/** Token usage for a single assistant turn, with the timestamp it actually happened at (not when it was observed). */
export interface TranscriptTurn {
  /** `message.id` of the API response; resumed/forked sessions copy their parent's turns with the same id. */
  messageId?: string;
  timestamp?: string;
  model?: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  /** The part of `cacheCreationTokens` written to the 1-hour cache (priced higher than 5-minute writes). */
  cacheCreation1hTokens: number;
  cacheReadTokens: number;
}

/** Transcripts reach tens of MB, so they are read in chunks of this size instead of loaded whole. */
const READ_CHUNK_BYTES = 1 << 20;
const READ_BUFFER = Buffer.allocUnsafe(READ_CHUNK_BYTES);

/**
 * Everything this module extracts lives in lines containing one of these: an assistant turn's
 * `"usage"`, a `compact_boundary`, and the `ai-title` / `custom-title` entries. The rest of a
 * transcript (about 95% of its bytes: tool results, attachments, request snapshots) is never needed.
 */
const RELEVANT_LINE_MARKERS = [Buffer.from('"usage"'), Buffer.from("compact_boundary"), Buffer.from('-title"')];

/** A line longer than this is dropped: real ones peak around 1 MB, and holding more would only risk the editor's memory. */
const MAX_LINE_BYTES = 64 << 20;

/** Titles are display text; a runaway one is cut so it is never held (or rendered) at full length. */
const MAX_TITLE_CHARS = 200;

/**
 * Calls `visit` with each line of the file that could matter (see RELEVANT_LINE_MARKERS), without
 * ever holding the whole file in memory. Lines are split and screened as raw bytes, so only the few
 * relevant ones are decoded to strings. Lines never straddle a multi-byte character, because 0x0A
 * cannot occur inside one in UTF-8. A line spanning several chunks is kept as a list of pieces and
 * joined once, so its cost stays linear in its length.
 */
function forEachRelevantLine(filePath: string, visit: (line: string) => void): void {
  let fd: number;
  try {
    fd = fs.openSync(filePath, "r");
  } catch {
    return;
  }

  const emit = (line: Buffer): void => {
    if (RELEVANT_LINE_MARKERS.some((marker) => line.includes(marker))) visit(line.toString("utf8"));
  };

  try {
    let pending: Buffer[] = []; // copied pieces of the unfinished line at the end of the previous chunks
    let pendingBytes = 0;
    let skipping = false; // the current line outgrew MAX_LINE_BYTES: drop it up to its newline
    for (;;) {
      let read: number;
      try {
        read = fs.readSync(fd, READ_BUFFER, 0, READ_CHUNK_BYTES, null);
      } catch {
        break; // a read error mid-file leaves what was parsed so far, like an unreadable file
      }
      if (read === 0) break;

      const chunk = READ_BUFFER.subarray(0, read);
      let start = 0;
      for (let end = chunk.indexOf(0x0a, start); end !== -1; end = chunk.indexOf(0x0a, start)) {
        const piece = chunk.subarray(start, end);
        if (skipping) skipping = false;
        else emit(pending.length > 0 ? Buffer.concat([...pending, piece]) : piece);
        pending = [];
        pendingBytes = 0;
        start = end + 1;
      }

      if (start < read && !skipping) {
        pending.push(Buffer.from(chunk.subarray(start))); // copied: READ_BUFFER is reused by the next read
        pendingBytes += read - start;
        if (pendingBytes > MAX_LINE_BYTES) {
          pending = [];
          pendingBytes = 0;
          skipping = true;
        }
      }
    }
    if (pending.length > 0) emit(Buffer.concat(pending)); // last line, no trailing newline
  } finally {
    fs.closeSync(fd);
  }
}

function emptyTotals(contextWindowTokens: number): UsageTotals {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheCreation1hTokens: 0,
    cacheReadTokens: 0,
    lastTurnInputTokens: 0,
    contextWindowTokens,
    compactionCount: 0,
    manualCompactionCount: 0,
    autoCompactionCount: 0,
  };
}

/**
 * Claude Code writes one entry per compaction, manual or auto:
 * `{"type":"system","subtype":"compact_boundary","timestamp":…,"compactMetadata":{"trigger":"manual"|"auto",…}}`.
 * A resumed session's transcript can start with a copy of its parent's
 * boundary; that is counted too, since the resumed conversation really did
 * start from compacted context.
 */
function isCompactBoundary(entry: any): boolean {
  return entry?.type === "system" && entry?.subtype === "compact_boundary";
}

/**
 * Sums token usage across every assistant turn in a Claude Code transcript, and
 * returns the per-turn breakdown alongside it. Each JSONL line is a loosely-typed
 * session entry; assistant entries carry a `message.usage` object shaped like the
 * Anthropic Messages API response. Lines that don't match (tool results, user
 * turns, malformed JSON) are skipped.
 *
 * Claude Code writes one line per content block (thinking, text, each tool_use)
 * of a single API response, and every one of them repeats that response's full
 * `usage`. Lines are therefore deduplicated by `message.id`, otherwise every
 * total is inflated ~2-3x.
 */
export function parseTranscriptWithTurns(
  filePath: string,
  contextWindowOverride?: number
): { totals: UsageTotals; turns: TranscriptTurn[] } {
  const totals = emptyTotals(resolveContextWindowTokens(undefined, contextWindowOverride));
  const turns: TranscriptTurn[] = [];
  const seenMessageIds = new Set<string>();
  // Titles are appended whenever they change, so the last one of each kind wins; a user's rename beats a generated title.
  let customTitle: string | undefined;
  let aiTitle: string | undefined;

  forEachRelevantLine(filePath, (line) => {
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      return;
    }

    const entryType = (entry as any)?.type;
    if (entryType === "custom-title" || entryType === "ai-title") {
      const value = (entry as any)[entryType === "custom-title" ? "customTitle" : "aiTitle"];
      if (typeof value === "string" && value.trim()) {
        const title = value.trim().slice(0, MAX_TITLE_CHARS);
        if (entryType === "custom-title") customTitle = title;
        else aiTitle = title;
      }
      return;
    }

    if (isCompactBoundary(entry)) {
      totals.compactionCount++;
      if ((entry as any).compactMetadata?.trigger === "manual") totals.manualCompactionCount++;
      else totals.autoCompactionCount++;
      const timestamp = (entry as any).timestamp;
      if (typeof timestamp === "string") totals.lastCompactionTimestamp = timestamp;
      return;
    }

    const usage = (entry as any)?.message?.usage;
    const model = (entry as any)?.message?.model;
    if (!usage || typeof usage !== "object") return;

    const messageId = (entry as any)?.message?.id;
    if (typeof messageId === "string") {
      if (seenMessageIds.has(messageId)) return;
      seenMessageIds.add(messageId);
    }

    const input = Number(usage.input_tokens) || 0;
    const output = Number(usage.output_tokens) || 0;
    const cacheCreate = Number(usage.cache_creation_input_tokens) || 0;
    const cacheCreate1h = Number(usage.cache_creation?.ephemeral_1h_input_tokens) || 0;
    const cacheRead = Number(usage.cache_read_input_tokens) || 0;

    totals.inputTokens += input;
    totals.outputTokens += output;
    totals.cacheCreationTokens += cacheCreate;
    totals.cacheCreation1hTokens += cacheCreate1h;
    totals.cacheReadTokens += cacheRead;
    totals.lastTurnInputTokens = input + cacheCreate + cacheRead;

    const timestamp = (entry as any)?.timestamp;
    const turnModel = typeof model === "string" && model.length > 0 ? model : undefined;
    if (turnModel) totals.model = turnModel;

    turns.push({
      messageId: typeof messageId === "string" ? messageId : undefined,
      timestamp: typeof timestamp === "string" ? timestamp : undefined,
      model: turnModel,
      inputTokens: input,
      outputTokens: output,
      cacheCreationTokens: cacheCreate,
      cacheCreation1hTokens: cacheCreate1h,
      cacheReadTokens: cacheRead,
    });
  });

  totals.contextWindowTokens = resolveContextWindowTokens(totals.model, contextWindowOverride);
  totals.title = customTitle ?? aiTitle;

  return { totals, turns };
}

/** Convenience wrapper for callers that only need the cumulative totals, not the per-turn breakdown. */
export function parseTranscript(filePath: string, contextWindowOverride?: number): UsageTotals {
  return parseTranscriptWithTurns(filePath, contextWindowOverride).totals;
}
