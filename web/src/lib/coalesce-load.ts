/** Runs `load` one at a time. A request that comes while one is running asks for one more after it, however many come. */
export function coalesceLoad(load: () => Promise<unknown>): { (): void; stop(): void } {
  let busy = false;
  let again = false;
  let stopped = false;
  const run = () => {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    void load().catch(() => {}).finally(() => {
      busy = false;
      if (!again) return;
      again = false;
      run();
    });
  };
  return Object.assign(run, { stop: () => { stopped = true; } });
}
