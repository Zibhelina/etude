// Pure autosave state machine for Notebook panes: debounces edits, coalesces patches while a write is
// in flight, hands off unsaved edits on page switch, handles 409 conflict absorb-and-retry, and retries
// transient background-page failures on a timer without ever wedging the active page or holdReload.

export type SaveState = "saved" | "saving" | "error";

export type SavePatchLike = {
  doc?: unknown;
  content?: unknown;
};

export interface SaveRequestOptions {
  keepalive?: boolean;
}

export interface SaveHooks<TNote, TPatch extends SavePatchLike> {
  base?(target: string): string | undefined;
  conflict?(target: string, patch: TPatch): Promise<TNote | null>;
  /** Same as base/conflict, for a local file on disk whose mtime moved on. */
  fileBase?(target: string): string | undefined;
  fileConflict?(target: string, patch: TPatch): Promise<TNote | null>;
}

export interface NoteSaverOptions<TNote, TPatch extends SavePatchLike> {
  debounceMs?: number;
  /** Base delay before retrying a failed background/handover save (multiplied by attempt count). */
  retryMs?: number;
  /** Total attempts for a background/handover save before giving up (default 3: 1 initial + 2 retries). */
  maxRetries?: number;
  save: (id: string, patch: TPatch & { base?: string }, opts?: SaveRequestOptions) => Promise<TNote | null>;
  onSaved?: (note: TNote, sent: TPatch) => void;
  onError?: (error: unknown, target: string) => void;
  onStateChange?: (state: SaveState) => void;
  getHooks?: () => SaveHooks<TNote, TPatch> | undefined;
}

export interface FlushOptions {
  keepalive?: boolean;
  /** Only drain background handover jobs without cutting short an active debounce timer. */
  handoverOnly?: boolean;
}

type QueuedSave<TPatch> = { id: string; patch: TPatch; tries?: number };

export function errorStatus(e: unknown): number | null {
  if (typeof e !== "object" || e === null || !("status" in e)) return null;
  const s = (e as { status?: unknown }).status;
  return typeof s === "number" ? s : null;
}

export function isRetryableSaveError(e: unknown): boolean {
  const status = errorStatus(e);
  if (status === null) return true;
  return !(status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429);
}

export class NoteSaver<TNote, TPatch extends SavePatchLike> {
  private currentId: string | null = null;
  private pending: QueuedSave<TPatch> | null = null;
  private handover: QueuedSave<TPatch>[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private activeTarget: string | null = null;
  private stateValue: SaveState = "saved";
  private disposed = false;
  // Mutable flags read by an active flush loop so a full/keepalive flush requested mid-flight upgrades it.
  private flushIncludePending = false;
  private flushKeepalive = false;

  private readonly debounceMs: number;
  private readonly retryMs: number;
  private readonly maxRetries: number;
  private readonly opts: NoteSaverOptions<TNote, TPatch>;

  constructor(opts: NoteSaverOptions<TNote, TPatch>) {
    this.opts = opts;
    this.debounceMs = opts.debounceMs ?? 600;
    this.retryMs = opts.retryMs ?? 1500;
    this.maxRetries = opts.maxRetries ?? 3;
  }

  get state(): SaveState {
    return this.stateValue;
  }

  private setState(next: SaveState) {
    if (this.disposed) return;
    if (this.stateValue === next) return;
    this.stateValue = next;
    this.opts.onStateChange?.(next);
  }

  private pushHandover(job: QueuedSave<TPatch>) {
    const i = this.handover.findIndex((x) => x.id === job.id);
    if (i >= 0) {
      this.handover[i] = { id: job.id, patch: { ...this.handover[i].patch, ...job.patch }, tries: 0 };
    } else {
      this.handover.push(job);
    }
  }

  private absorb(target: string, p: TPatch) {
    for (let i = 0; i < this.handover.length; ) {
      if (this.handover[i].id === target) Object.assign(p, this.handover.splice(i, 1)[0].patch);
      else i++;
    }
    if (this.pending?.id === target) {
      Object.assign(p, this.pending.patch);
      this.pending = null;
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
    }
  }

  private scheduleRetry(tries: number) {
    if (this.disposed) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = this.retryMs * Math.max(1, tries);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.disposed) return;
      void this.flush({ handoverOnly: true });
    }, delay);
  }

  /** Switch the active page; any unsaved patch for the previous page moves to handover and flushes. */
  setTarget(id: string | null) {
    if (this.currentId === id) return;
    if (this.pending) {
      this.pushHandover(this.pending);
      this.pending = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.currentId = id;
    if (this.handover.length && !this.disposed) {
      void this.flush();
    } else if (!this.pending && !this.handover.length && !this.inFlight) {
      this.setState("saved");
    }
  }

  /** Queue an edit for the active page; writes after `debounceMs` of quiet. */
  queue(patch: TPatch) {
    if (this.disposed) return;
    const target = this.currentId;
    if (!target) return;
    this.pending =
      this.pending?.id === target
        ? { id: target, patch: { ...this.pending.patch, ...patch } }
        : { id: target, patch: { ...patch } };
    this.setState("saving");
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.disposed) return;
      void this.flush();
    }, this.debounceMs);
  }

  /** Write queued edits immediately. Only one write runs at a time so slow saves never collide. */
  async flush(opts?: FlushOptions): Promise<void> {
    const handoverOnly = !!opts?.handoverOnly;
    if (!handoverOnly) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;

    if (this.inFlight) {
      if (!handoverOnly) this.flushIncludePending = true;
      if (opts?.keepalive) this.flushKeepalive = true;
      return this.inFlight;
    }
    if (!this.handover.length && (handoverOnly || !this.pending)) return;

    this.flushIncludePending = !handoverOnly;
    this.flushKeepalive = !!opts?.keepalive;

    let stopPending = false;
    const nextJob = (): QueuedSave<TPatch> | null => {
      if (this.handover.length) return this.handover.shift()!;
      if (this.flushIncludePending && !stopPending && this.pending && !this.debounceTimer) {
        const j = this.pending;
        this.pending = null;
        return j;
      }
      return null;
    };

    let run: Promise<void> | null = null;
    run = (async () => {
      const failed: QueuedSave<TPatch>[] = [];
      let activeErr = false;
      try {
        let job: QueuedSave<TPatch> | null;
        while ((job = nextJob())) {
          const { id: target, patch: p } = job;
          this.activeTarget = target;
          if (target === this.currentId) this.setState("saving");
          try {
            const hooks = this.opts.getHooks?.();
            const base =
              p.doc !== undefined
                ? hooks?.base?.(target)
                : p.content !== undefined
                  ? hooks?.fileBase?.(target)
                  : undefined;
            const reqOpts = this.flushKeepalive ? { keepalive: true } : undefined;
            let n: TNote | null;
            try {
              n = await this.opts.save(target, (base ? { ...p, base } : p) as TPatch & { base?: string }, reqOpts);
            } catch (e) {
              const settle =
                p.doc !== undefined
                  ? hooks?.conflict
                  : p.content !== undefined
                    ? hooks?.fileConflict
                    : undefined;
              if (!(errorStatus(e) === 409 && settle)) throw e;
              this.absorb(target, p);
              n = await settle(target, p);
            }
            if (n) this.opts.onSaved?.(n, p);
          } catch (e) {
            this.opts.onError?.(e, target);
            if (target === this.currentId) {
              this.pending = {
                id: target,
                patch: { ...p, ...(this.pending?.id === target ? this.pending.patch : {}) },
              };
              stopPending = true;
              activeErr = true;
              this.setState("error");
            } else {
              const tries = (job.tries ?? 0) + 1;
              if (isRetryableSaveError(e) && tries < this.maxRetries) {
                failed.push({ id: target, patch: p, tries });
              }
            }
          }
        }
        // Re-queue retryable background failures without wedging the active page; coalesce behind newer edits.
        let maxFailedTries = 0;
        for (const f of failed) {
          maxFailedTries = Math.max(maxFailedTries, f.tries ?? 1);
          const i = this.handover.findIndex((x) => x.id === f.id);
          if (i >= 0) {
            this.handover[i] = {
              id: f.id,
              patch: { ...f.patch, ...this.handover[i].patch },
              tries: f.tries,
            };
          } else {
            this.handover.push(f);
          }
        }
        if (failed.length && !this.disposed) {
          this.scheduleRetry(maxFailedTries);
        }
        if (!activeErr) {
          this.setState(this.pending || this.handover.length ? "saving" : "saved");
        }
      } finally {
        this.activeTarget = null;
        if (this.inFlight === run) this.inFlight = null;
      }
    })();
    this.inFlight = run;
    return run;
  }

  /** Edits typed and not yet written, or a write/retry on its way. */
  busy(): boolean {
    return (
      !!this.pending ||
      this.handover.length > 0 ||
      !!this.debounceTimer ||
      !!this.retryTimer ||
      !!this.inFlight
    );
  }

  /** True when `target` is currently saving, queued in pending, or waiting in handover. */
  has(target: string): boolean {
    return (
      this.activeTarget === target ||
      this.pending?.id === target ||
      this.handover.some((x) => x.id === target)
    );
  }

  /** Swap what's waiting to be written (after a merge put a newer page in the editor). */
  repending(patch: TPatch, target?: string) {
    if (this.pending && (!target || this.pending.id === target)) {
      this.pending = { ...this.pending, patch: { ...this.pending.patch, ...patch } };
    }
    if (target) {
      for (let i = 0; i < this.handover.length; i++) {
        if (this.handover[i].id === target) {
          this.handover[i] = { ...this.handover[i], patch: { ...this.handover[i].patch, ...patch } };
        }
      }
    }
  }

  /** Re-enable state notifications after a React StrictMode dev remount. */
  revive() {
    this.disposed = false;
  }

  /**
   * Tear down on unmount: stop future state mutations and retry timers, while flushing any
   * already-queued edits with `keepalive: true` so the HTTP write still finishes.
   */
  dispose(): Promise<void> {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    return this.flush({ keepalive: true });
  }
}
