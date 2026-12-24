// Pure autosave state machine for Notebook panes: debounces edits, coalesces patches while a write is
// in flight, hands off unsaved edits on page switch, handles 409 conflict absorb-and-retry, and retries
// transient background-page failures on a timer without ever wedging the active page or holdReload.

export type SaveState = "saved" | "saving" | "error";

export type SavePatchLike = {
  doc?: unknown;
  content?: unknown;
  scene?: unknown;
  board?: unknown;
};

export function hasNoteBody(patch: SavePatchLike) {
  return patch.doc !== undefined || patch.content !== undefined || patch.scene !== undefined || patch.board !== undefined;
}

// Keep the draft renderable across pane changes without serializing the upload job.
const scenePreparations = new WeakMap<object, () => Promise<unknown>>();
export function deferScene<T extends object>(scene: T, prepare: () => Promise<T>): T {
  scenePreparations.set(scene, prepare);
  return scene;
}

// A canvas keeps its picture bytes until the server has a drawing that names them.
const sceneListeners = new WeakMap<object, () => void>();
export function onSceneSaved(scene: object, listener: () => void) {
  sceneListeners.set(scene, listener);
}
export function sceneSaved(scene: unknown) {
  if (typeof scene === "object" && scene !== null) sceneListeners.get(scene)?.();
}

export interface SaveRequestOptions {
  keepalive?: boolean;
}

export interface SaveHooks<TNote, TPatch extends SavePatchLike> {
  base?(target: string): string | undefined;
  conflict?(target: string, patch: TPatch, absorbLatest: () => void): Promise<TNote | null>;
  /** A defined file base opts text content into the three-way file merge. */
  fileBase?(target: string): string | undefined;
  fileConflict?(target: string, patch: TPatch, absorbLatest: () => void): Promise<TNote | null>;
}

export interface NoteSaverOptions<TNote, TPatch extends SavePatchLike> {
  debounceMs?: number;
  /** Base delay before retrying a failed background/handover save (multiplied by attempt count). */
  retryMs?: number;
  /** A workspace writer can keep its target after the last editor detaches. */
  retryActive?: (id: string) => boolean;
  /** Total attempts for a background/handover save before giving up (default 3: 1 initial + 2 retries). */
  maxRetries?: number;
  /** Receives a private request copy. Transports may normalize it in place before sending. */
  save: (id: string, patch: TPatch & { base?: string }, opts?: SaveRequestOptions) => Promise<TNote | null>;
  onSaved?: (note: TNote, sent: TPatch & { base?: string }) => void;
  onError?: (error: unknown, target: string) => void;
  onStateChange?: (state: SaveState) => void;
  getHooks?: () => SaveHooks<TNote, TPatch> | undefined;
}

export type FlushResult =
  | { ok: true; status: "saved" | "clean" }
  | { ok: false; status: "failed"; error: unknown }
  | { ok: false; status: "pending" };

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
  private failedInFlush: QueuedSave<TPatch>[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<FlushResult> | null = null;
  private activeJob: QueuedSave<TPatch> | null = null;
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

  get writing() {
    return this.inFlight;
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

  private scheduleRetry(tries: number, handoverOnly = true) {
    if (this.disposed) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = this.retryMs * Math.max(1, tries);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.disposed) return;
      void this.flush({ handoverOnly });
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

  /** Queue an edit for `targetId` (defaults to the active page); writes after `debounceMs` of quiet, or hands off immediately for non-active targets. */
  queue(patch: TPatch, targetId?: string) {
    // A completed media upload still has an explicit destination after its pane unmounts.
    if (this.disposed && (!targetId || patch.scene === undefined)) return;
    const target = targetId ?? this.currentId;
    if (!target) return;
    if (this.disposed || target !== this.currentId) {
      this.pushHandover({ id: target, patch: { ...patch } });
      if (this.stateValue !== "error") this.setState("saving");
      void this.flush({ handoverOnly: true, keepalive: this.disposed });
      return;
    }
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
  async flush(opts?: FlushOptions): Promise<FlushResult> {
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
    if (!this.handover.length && (handoverOnly || !this.pending)) {
      return this.pending ? { ok: false, status: "pending" } : { ok: true, status: "clean" };
    }

    this.flushIncludePending = !handoverOnly;
    this.flushKeepalive = !!opts?.keepalive;

    const nextJob = (): QueuedSave<TPatch> | null => {
      if (this.handover.length) return this.handover.shift()!;
      if (this.flushIncludePending && this.pending && !this.debounceTimer) {
        const j = this.pending;
        this.pending = null;
        return j;
      }
      return null;
    };

    // Publish the lock before any hook can throw synchronously or re-enter flush.
    let finish!: (result: FlushResult) => void, fail!: (error: unknown) => void;
    const run = new Promise<FlushResult>((resolve, reject) => { finish = resolve; fail = reject; });
    this.inFlight = run;
    void (async (): Promise<FlushResult> => {
      const failed: QueuedSave<TPatch>[] = [];
      this.failedInFlush = failed;
      const errors = new Map<string, unknown>();
      let activeErr = false;
      try {
        let job: QueuedSave<TPatch> | null;
        while ((job = nextJob())) {
          const { id: target } = job;
          // Consume the previous retry before saving, so each target has at most one failed job.
          const fi = failed.findIndex((entry) => entry.id === target);
          const p = fi < 0 ? job.patch : { ...failed.splice(fi, 1)[0].patch, ...job.patch };
          this.activeJob = { id: target, patch: p };
          if (target === this.currentId) {
            activeErr = false;
            this.setState("saving");
          }
          try {
            const hooks = this.opts.getHooks?.();
            const body = hasNoteBody(p);
            const fileBase = p.content !== undefined ? hooks?.fileBase?.(target) : undefined;
            const base = body ? fileBase ?? hooks?.base?.(target) : undefined;
            if (p.scene && typeof p.scene === "object") {
              const prepare = scenePreparations.get(p.scene);
              if (prepare) p.scene = await prepare();
            }
            const reqOpts = this.flushKeepalive ? { keepalive: true } : undefined;
            // Keep transport changes out of the recoverable draft and any retry.
            let sent = base !== undefined ? { ...p, base } : { ...p };
            let n: TNote | null;
            try {
              n = await this.opts.save(target, sent, reqOpts);
            } catch (e) {
              const settle =
                p.doc !== undefined
                  ? hooks?.conflict
                  : p.content !== undefined && (!hooks?.fileBase || fileBase !== undefined)
                    ? hooks?.fileConflict
                    : undefined;
              if (!(errorStatus(e) === 409 && settle)) throw e;
              this.absorb(target, p);
              n = await settle(target, p, () => this.absorb(target, p));
              sent = p;
            }
            // Clear activeJob before notifying onSaved so callers checking saver.has(target) see only truly newer queued edits.
            this.activeJob = null;
            errors.delete(target);
            if (n) sceneSaved(p.scene);
            if (n) this.opts.onSaved?.(n, sent);
          } catch (e) {
            this.activeJob = null;
            errors.set(target, e);
            this.opts.onError?.(e, target);
            // The user may have returned to this page while a newer handover was waiting.
            const newer = this.handover.find((x) => x.id === target);
            if (newer) {
              newer.patch = { ...p, ...newer.patch };
              continue;
            }
            if (target === this.currentId) {
              const queued = this.pending?.id === target ? this.pending.patch : null;
              this.pending = {
                id: target,
                patch: { ...p, ...queued },
              };
              // A newer edit may already have reached its debounce or unload deadline.
              if (queued && this.flushIncludePending && !this.debounceTimer) continue;
              // A detached editor cannot trigger its own retry. Exhausting the timer
              // budget leaves the patch intact for reconnect or a later explicit flush.
              if (!queued && this.opts.retryActive?.(target) && errorStatus(e) !== 409 && isRetryableSaveError(e)) {
                const tries = (job.tries ?? 0) + 1;
                this.pending.tries = tries;
                if (tries < this.maxRetries) this.scheduleRetry(tries, false);
              }
              this.flushIncludePending = false;
              activeErr = true;
              this.setState("error");
            } else {
              const tries = (job.tries ?? 0) + 1;
              if (isRetryableSaveError(e) && tries < this.maxRetries) failed.push({ id: target, patch: p, tries });
            }
          }
        }
        // Re-queue retryable background failures without wedging the active page; coalesce behind newer edits and never push behind an already-succeeded write.
        let maxFailedTries = 0;
        let requeued = false;
        for (const f of failed) {
          if (!errors.has(f.id)) continue;
          if (this.pending?.id === f.id) {
            this.pending = {
              id: f.id,
              patch: { ...f.patch, ...this.pending.patch },
            };
            continue;
          }
          requeued = true;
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
        if (requeued && !this.disposed) {
          this.scheduleRetry(maxFailedTries);
        }
        if (!activeErr) {
          this.setState(this.pending || this.handover.length ? "saving" : "saved");
        }
        if (errors.size) return { ok: false, status: "failed", error: errors.values().next().value };
        return this.pending || this.handover.length ? { ok: false, status: "pending" } : { ok: true, status: "saved" };
      } finally {
        this.activeJob = null;
        this.failedInFlush = [];
        if (this.inFlight === run) this.inFlight = null;
      }
    })().then(finish, fail);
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

  /** A snapshot for a replacement editor, including fields still awaiting acknowledgement. */
  pendingPatch(target: string): TPatch | undefined {
    let patch: TPatch | undefined;
    for (const job of [...this.failedInFlush, this.activeJob, ...this.handover, this.pending]) {
      if (job?.id !== target) continue;
      if (patch) Object.assign(patch, job.patch);
      else patch = { ...job.patch };
    }
    return patch;
  }

  /** True when `target` is currently saving, queued in pending, or waiting in handover. */
  has(target: string): boolean {
    return (
      this.activeJob?.id === target ||
      this.pending?.id === target ||
      this.handover.some((x) => x.id === target) ||
      this.failedInFlush.some((x) => x.id === target)
    );
  }

  /** True when `target` still has an unsaved patch containing `key` queued in pending or handover. */
  hasKey(target: string, key: keyof TPatch): boolean {
    if (this.activeJob?.id === target && this.activeJob.patch[key] !== undefined) return true;
    if (this.pending?.id === target && this.pending.patch[key] !== undefined) return true;
    if (this.handover.some((x) => x.id === target && x.patch[key] !== undefined)) return true;
    if (this.failedInFlush.some((x) => x.id === target && x.patch[key] !== undefined)) return true;
    return false;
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
      for (let i = 0; i < this.failedInFlush.length; i++) {
        if (this.failedInFlush[i].id === target) {
          this.failedInFlush[i] = { ...this.failedInFlush[i], patch: { ...this.failedInFlush[i].patch, ...patch } };
        }
      }
    }
  }

  /** Explicitly abandon a failed draft. An outstanding request cannot be cancelled here. */
  discardFailed(): boolean {
    if (this.inFlight || this.stateValue !== "error" || !this.pending || this.handover.length) return false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.retryTimer = this.debounceTimer = null;
    this.pending = null;
    this.setState("saved");
    return true;
  }

  /** Re-enable state notifications after a React StrictMode dev remount. */
  revive() {
    this.disposed = false;
  }

  /**
   * Tear down on unmount: stop future state mutations and retry timers, while flushing any
   * already-queued edits with `keepalive: true` so the HTTP write still finishes.
   */
  dispose(): Promise<FlushResult> {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    return this.flush({ keepalive: true });
  }
}
