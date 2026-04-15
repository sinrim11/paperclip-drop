// OpenAI / Codex CLI token pricing (USD per 1M tokens).
//
// Codex CLI's JSONL stream only emits token counts, never a dollar cost, so
// the heartbeat service derives an API-equivalent cost at ledger time. The
// token counts reported by Codex are *session-cumulative*, so this module
// must be fed the normalized session-delta usage produced by
// `resolveNormalizedUsageForSession`, not the raw adapter usage. Otherwise a
// single run would be billed the entire historical conversation.

export interface CodexModelPricing {
  inputPerMillion: number;
  cachedInputPerMillion: number;
  outputPerMillion: number;
}

export interface CodexUsageInput {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

const PRICING: Record<string, CodexModelPricing> = {
  // GPT-5 family (flagship + codex variants share the same token pricing).
  "gpt-5": { inputPerMillion: 1.25, cachedInputPerMillion: 0.125, outputPerMillion: 10 },
  "gpt-5.3-codex": { inputPerMillion: 1.25, cachedInputPerMillion: 0.125, outputPerMillion: 10 },
  "gpt-5.3-codex-spark": { inputPerMillion: 1.25, cachedInputPerMillion: 0.125, outputPerMillion: 10 },
  "gpt-5.4": { inputPerMillion: 1.25, cachedInputPerMillion: 0.125, outputPerMillion: 10 },
  "gpt-5-mini": { inputPerMillion: 0.25, cachedInputPerMillion: 0.025, outputPerMillion: 2 },
  "gpt-5-nano": { inputPerMillion: 0.05, cachedInputPerMillion: 0.005, outputPerMillion: 0.4 },
  // Reasoning models.
  o3: { inputPerMillion: 2, cachedInputPerMillion: 0.5, outputPerMillion: 8 },
  "o3-mini": { inputPerMillion: 1.1, cachedInputPerMillion: 0.55, outputPerMillion: 4.4 },
  "o4-mini": { inputPerMillion: 1.1, cachedInputPerMillion: 0.275, outputPerMillion: 4.4 },
  // Dedicated codex mini.
  "codex-mini-latest": { inputPerMillion: 1.5, cachedInputPerMillion: 0.375, outputPerMillion: 6 },
};

const DEFAULT_PRICING: CodexModelPricing = PRICING["gpt-5.3-codex"];

export function resolveCodexModelPricing(model: string | null | undefined): CodexModelPricing {
  if (!model) return DEFAULT_PRICING;
  const key = model.trim();
  if (!key) return DEFAULT_PRICING;
  return PRICING[key] ?? PRICING[key.toLowerCase()] ?? DEFAULT_PRICING;
}

export function computeCodexCostUsd(
  model: string | null | undefined,
  usage: CodexUsageInput,
): number | null {
  const inputTokens = Number.isFinite(usage.inputTokens) ? Math.max(0, usage.inputTokens) : 0;
  const cachedInputTokens = Number.isFinite(usage.cachedInputTokens)
    ? Math.max(0, Math.min(usage.cachedInputTokens, inputTokens))
    : 0;
  const outputTokens = Number.isFinite(usage.outputTokens) ? Math.max(0, usage.outputTokens) : 0;
  if (inputTokens === 0 && outputTokens === 0) return null;

  const pricing = resolveCodexModelPricing(model);
  const freshInputTokens = inputTokens - cachedInputTokens;
  const cost =
    (freshInputTokens * pricing.inputPerMillion) / 1_000_000 +
    (cachedInputTokens * pricing.cachedInputPerMillion) / 1_000_000 +
    (outputTokens * pricing.outputPerMillion) / 1_000_000;
  return Number.isFinite(cost) ? cost : null;
}
