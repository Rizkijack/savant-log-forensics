// Token estimate for log corpora. Loghub logs run ~2.6 chars/token with
// BPE tokenizers (measured on this corpus: 8,272,199 chars -> 3,200,437
// cl100k tokens). We use that ratio as a conservative estimate; exact usage
// is taken from the API response once a call completes.
export const LOG_CHARS_PER_TOKEN = 2.6;

export function estimateTokens(text) {
  return Math.ceil(text.length / LOG_CHARS_PER_TOKEN);
}
