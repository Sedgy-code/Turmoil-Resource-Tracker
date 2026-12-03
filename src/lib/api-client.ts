/** The Hub's own requests from the browser: JSON both ways, never a stale copy, and plain errors. */
export const OFFLINE_MESSAGE = "Can’t reach the tracker. Check your internet connection and try again.";
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", ...options?.headers },
      cache: "no-store",
    });
  } catch {
    // The browser's own network errors are English-only and unclear.
    throw new Error(OFFLINE_MESSAGE);
  }
  let data: { error?: string; code?: string };
  try {
    data = await response.json();
  } catch {
    data = { error: response.ok ? undefined : "Something went wrong. Please try again." };
  }
  if (!response.ok) {
    const error = new Error(data.error || "Something went wrong. Please try again.");
    Object.assign(error, { status: response.status, code: data.code });
    throw error;
  }
  return data as T;
}
