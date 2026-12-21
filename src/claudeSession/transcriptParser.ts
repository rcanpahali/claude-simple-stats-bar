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

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { totals, turns };
  }

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;

    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }

    if (isCompactBoundary(entry)) {
      totals.compactionCount++;
      if ((entry as any).compactMetadata?.trigger === "manual") totals.manualCompactionCount++;
      else totals.autoCompactionCount++;
      const timestamp = (entry as any).timestamp;
      if (typeof timestamp === "string") totals.lastCompactionTimestamp = timestamp;
      continue;
    }

    const usage = (entry as any)?.message?.usage;
    const model = (entry as any)?.message?.model;
    if (!usage || typeof usage !== "object") continue;

    const messageId = (entry as any)?.message?.id;
    if (typeof messageId === "string") {
      if (seenMessageIds.has(messageId)) continue;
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
  }

  totals.contextWindowTokens = resolveContextWindowTokens(totals.model, contextWindowOverride);

  return { totals, turns };
}

/** Convenience wrapper for callers that only need the cumulative totals, not the per-turn breakdown. */
export function parseTranscript(filePath: string, contextWindowOverride?: number): UsageTotals {
  return parseTranscriptWithTurns(filePath, contextWindowOverride).totals;
}
