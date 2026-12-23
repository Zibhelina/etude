/**
 * Memoizes an async boot function while it succeeds, but clears the cached promise on rejection
 * so a transient storage/OPFS lock failure never permanently poisons subsequent worker requests.
 */
export function createRetryableBoot<T>(boot: () => Promise<T>) {
  let current: Promise<T> | null = null;
  return {
    ensure(): Promise<T> {
      if (!current) {
        current = boot().catch((err) => {
          current = null;
          throw err;
        });
      }
      return current;
    },
    reset(): void {
      current = null;
    },
  };
}
