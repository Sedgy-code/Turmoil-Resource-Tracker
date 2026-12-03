/** How long to wait before the second try: long enough for a hiccup to pass, short enough not to notice. */
export const RETRY_WAIT_MS = 1000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sends a request, and once more after a short wait if the connection failed or the server had a
 * problem (5xx). Never for sign-in problems or other refusals (4xx): trying again won't change
 * those. Only for requests that are safe to send twice, such as loading who is signed in.
 */
export async function tryTwice<T>(request: () => Promise<T>, wait: (ms: number) => Promise<void> = pause): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const status = (error as { status?: unknown } | null)?.status;
    if (typeof status === "number" && status < 500) throw error;
    await wait(RETRY_WAIT_MS);
    return request();
  }
}
