// Groq's free tier gives each model its own small per-minute token allowance, so when one
// model is busy (HTTP 429) the next one can usually still answer (P12-02).

/** True for Groq's "rate limit reached" error. */
function isRateLimited(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { status?: unknown }).status === 429;
}

/** Asks each model in turn, moving on only when one is rate limited; other errors are thrown at once. */
export async function askFirstAvailableModel<T>(models: string[], ask: (model: string) => Promise<T>): Promise<T> {
  let lastError: unknown = new Error("No model to ask");
  for (const model of models) {
    try {
      return await ask(model);
    } catch (error) {
      if (!isRateLimited(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}
