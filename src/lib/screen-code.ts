/**
 * The code for a screen that downloads only when it's needed (src/components/lazy-screens.tsx).
 * It downloads once and is kept, so a screen opened again shows straight away; after a failed
 * download (no connection, say) the next try downloads again.
 */
export interface ScreenCode<T> {
  /** The code, once it has arrived. */
  current(): T | undefined;
  /** Starts the download, or joins the one already under way. */
  load(): Promise<T>;
}

export function screenCode<T>(download: () => Promise<T>): ScreenCode<T> {
  let arrived: T | undefined;
  let downloading: Promise<T> | undefined;
  return {
    current: () => arrived,
    load() {
      downloading ??= download().then(
        (code) => (arrived = code),
        (error: unknown) => {
          downloading = undefined;
          throw error;
        },
      );
      return downloading;
    },
  };
}

/** What the browser says about the phone's connection (navigator.connection isn't in every browser). */
export interface ConnectionHints {
  onLine?: boolean;
  connection?: { saveData?: boolean };
}

/** Screens fetched quietly in the background wait when the phone asks to save data, or is offline. */
export function backgroundDownloadsAllowed(hints: ConnectionHints): boolean {
  return hints.onLine !== false && hints.connection?.saveData !== true;
}
