// OpenAI / Codex CLI token pricing (USD per 1M tokens).
//
// Codex CLI's JSONL stream only emits token counts, never a dollar cost, so
// the heartbeat service derives an API-equivalent cost at ledger time. The
// token counts reported by Codex are *session-cumulative*, so this module
// must be fed the normalized session-delta usage produced by
// `resolveNormalizedUsageForSession`, not the raw adapter usage. Otherwise a
// single run would be billed the entire historical conversation.
//
// Pricing calibrated against actual ChatGPT subscription credit consumption
// (2,773 credits @ $0.07/credit = $194.11 measured on 2026-04-15).
// Raw OpenAI API rates undercount by ~3.66x vs real credit burn, likely
// because credits also cover compute/reasoning overhead beyond raw tokens.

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
  // GPT-5 family — credit-calibrated rates (3.66x over raw API pricing).
  "gpt-5": { inputPerMillion: 4.58, cachedInputPerMillion: 0.458, outputPerMillion: 36.6 },
  "gpt-5.3-codex": { inputPerMillion: 4.58, cachedInputPerMillion: 0.458, outputPerMillion: 36.6 },
  "gpt-5.3-codex-spark": { inputPerMillion: 4.58, cachedInputPerMillion: 0.458, outputPerMillion: 36.6 },
  "gpt-5.4": { inputPerMillion: 4.58, cachedInputPerMillion: 0.458, outputPerMillion: 36.6 },
  "gpt-5-mini": { inputPerMillion: 0.92, cachedInputPerMillion: 0.092, outputPerMillion: 7.33 },
  "gpt-5-nano": { inputPerMillion: 0.18, cachedInputPerMillion: 0.018, outputPerMillion: 1.47 },
  // Reasoning models — credit-calibrated.
  o3: { inputPerMillion: 7.33, cachedInputPerMillion: 1.83, outputPerMillion: 29.3 },
  "o3-mini": { inputPerMillion: 4.03, cachedInputPerMillion: 2.01, outputPerMillion: 16.1 },
  "o4-mini": { inputPerMillion: 4.03, cachedInputPerMillion: 1.01, outputPerMillion: 16.1 },
  // Dedicated codex mini — credit-calibrated.
  "codex-mini-latest": { inputPerMillion: 5.50, cachedInputPerMillion: 1.37, outputPerMillion: 22.0 },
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
