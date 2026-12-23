export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
  /** 5-minute cache write rate (1.25x input). */
  cacheWritePerMillion?: number;
  /** 1-hour cache write rate; defaults to 2x `inputPerMillion`, Anthropic's published multiplier. */
  cacheWrite1hPerMillion?: number;
  cacheReadPerMillion?: number;
}

/**
 * Default USD rates per 1,000,000 tokens for the current Claude model lineup
 * (as of 2026-12). Anthropic pricing changes over time, so this table is a
 * convenience default, not a guarantee — `claudeSimpleStatsBar.pricing` entries
 * override a matching model id here, and new/renamed models can be added
 * the same way.
 */
export const DEFAULT_PRICING: Record<string, ModelPricing> = {
  "claude-sonnet-5": {
    inputPerMillion: 2,
    outputPerMillion: 10,
    cacheWritePerMillion: 2.5,
    cacheReadPerMillion: 0.2,
  },
  "claude-sonnet-5-5": {
    inputPerMillion: 2,
    outputPerMillion: 10,
    cacheWritePerMillion: 2.5,
    cacheReadPerMillion: 0.1,
  },
  "claude-sonnet-5-6": {
    inputPerMillion: 2,
    outputPerMillion: 10,
    cacheWritePerMillion: 2.5,
    cacheReadPerMillion: 0.1,
  },
  "claude-opus-5": {
    inputPerMillion: 5,
    outputPerMillion: 25,
    cacheWritePerMillion: 6.25,
    cacheReadPerMillion: 0.5,
  },
  "claude-opus-5-5": {
    inputPerMillion: 4,
    outputPerMillion: 20,
    cacheWritePerMillion: 5,
    cacheReadPerMillion: 0.2,
  },
  "claude-opus-5-6": {
    inputPerMillion: 4,
    outputPerMillion: 20,
    cacheWritePerMillion: 5,
    cacheReadPerMillion: 0.2,
  },
  // ponytail: Haiku 5.5 is tiered; these are the <=100k-prompt rates ($0.50/$2.50 above that)
  "claude-haiku-5-5": {
    inputPerMillion: 0.1,
    outputPerMillion: 0.5,
    cacheWritePerMillion: 0.125,
    cacheReadPerMillion: 0.01,
  },
  "claude-haiku-4-5": {
    inputPerMillion: 1,
    outputPerMillion: 5,
    cacheWritePerMillion: 1.25,
    cacheReadPerMillion: 0.1,
  },
  "claude-haiku-4-5-20251001": {
    inputPerMillion: 1,
    outputPerMillion: 5,
    cacheWritePerMillion: 1.25,
    cacheReadPerMillion: 0.1,
  },
  "claude-sonnet-4-6": {
    inputPerMillion: 3,
    outputPerMillion: 15,
    cacheWritePerMillion: 3.75,
    cacheReadPerMillion: 0.3,
  },
  "claude-fable-5": {
    inputPerMillion: 10,
    outputPerMillion: 50,
    cacheWritePerMillion: 12.5,
    cacheReadPerMillion: 1,
  },
  "claude-fable-5-1": {
    inputPerMillion: 10,
    outputPerMillion: 50,
    cacheWritePerMillion: 12.5,
    cacheReadPerMillion: 0.25,
  },
  "claude-fable-5-2": {
    inputPerMillion: 8,
    outputPerMillion: 40,
    cacheWritePerMillion: 10,
    cacheReadPerMillion: 0.2,
  },
};

/** Merges user-configured rates on top of the shipped defaults; user entries win on a matching model id. */
export function resolvePricing(
  userPricing: Record<string, ModelPricing>
): Record<string, ModelPricing> {
  return { ...DEFAULT_PRICING, ...userPricing };
}

/** Whole cents, truncated (never rounded up): 3.687 -> "$3.68". */
export function formatUsd(value: number): string {
  return `$${(Math.floor(value * 100 + 1e-9) / 100).toFixed(2)}`;
}

export interface TokenUsageLike {
  model?: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  /** The part of `cacheCreationTokens` written to the 1-hour cache. */
  cacheCreation1hTokens: number;
  cacheReadTokens: number;
}

export function estimateCostUsd(
  usage: TokenUsageLike,
  pricing: Record<string, ModelPricing>
): number | undefined {
  if (!usage.model) return undefined;

  const rates = pricing[usage.model];
  if (!rates) return undefined;

  const inputCost = (usage.inputTokens / 1_000_000) * rates.inputPerMillion;
  const outputCost = (usage.outputTokens / 1_000_000) * rates.outputPerMillion;
  const cacheWrite5mTokens = usage.cacheCreationTokens - usage.cacheCreation1hTokens;
  const cacheWriteCost = rates.cacheWritePerMillion
    ? (cacheWrite5mTokens / 1_000_000) * rates.cacheWritePerMillion
    : 0;
  const cacheWrite1hRate = rates.cacheWrite1hPerMillion ?? rates.inputPerMillion * 2;
  const cacheWrite1hCost = (usage.cacheCreation1hTokens / 1_000_000) * cacheWrite1hRate;
  const cacheReadCost = rates.cacheReadPerMillion
    ? (usage.cacheReadTokens / 1_000_000) * rates.cacheReadPerMillion
    : 0;

  return inputCost + outputCost + cacheWriteCost + cacheWrite1hCost + cacheReadCost;
}
