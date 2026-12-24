/**
 * One load at a time. Asking again while one runs may be about something it already missed (a note just made or
 * moved), so that starts one more load after it, shared by everyone who asked meanwhile. A load for a target
 * starts at once.
 */
export function createReloadQueue<T>(load: (target?: T) => Promise<void>) {
  let active: Promise<void> | null = null;
  let trailing: Promise<void> | null = null;
  return function request(target?: T): Promise<void> {
    if (target === undefined && active) {
      return (trailing ??= active.catch(() => {}).then(() => {
        trailing = null;
        return request();
      }));
    }
    const run: Promise<void> = load(target).finally(() => {
      if (active === run) active = null;
    });
    active = run;
    return run;
  };
}
