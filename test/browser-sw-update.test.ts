import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  attachSwUpdate,
  BACKGROUND_UPDATE_MS,
  type SwContainerLike,
  type SwDocumentLike,
  type SwRegistrationLike,
  type SwWorkerLike,
  type WebUpdateHandle,
} from "../src/browser/sw-update.ts";

class FakeTarget {
  private readonly map = new Map<string, Set<EventListenerOrEventListenerObject>>();
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    let set = this.map.get(type);
    if (!set) {
      set = new Set();
      this.map.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.map.get(type)?.delete(listener);
  }
  emit(type: string): void {
    for (const listener of [...(this.map.get(type) ?? [])]) {
      const event = { type } as Event;
      if (typeof listener === "function") listener(event);
      else listener.handleEvent(event);
    }
  }
  listenerCount(type: string): number {
    return this.map.get(type)?.size ?? 0;
  }
}

class FakeWorker extends FakeTarget implements SwWorkerLike {
  state: string;
  readonly messages: unknown[] = [];
  constructor(state: string) {
    super();
    this.state = state;
  }
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  setState(next: string): void {
    this.state = next;
    this.emit("statechange");
  }
}

class FakeRegistration extends FakeTarget implements SwRegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  updateCalls = 0;
  rejectUpdate = false;
  async update(): Promise<void> {
    this.updateCalls++;
    if (this.rejectUpdate) throw new Error("offline");
  }
}

class FakeContainer extends FakeTarget implements SwContainerLike {
  controller: unknown;
  constructor(controller: unknown) {
    super();
    this.controller = controller;
  }
}

class FakeDocument extends FakeTarget implements SwDocumentLike {
  visibilityState: string;
  constructor(state: "visible" | "hidden" = "visible") {
    super();
    this.visibilityState = state;
  }
  setVisibility(state: "visible" | "hidden"): void {
    this.visibilityState = state;
    this.emit("visibilitychange");
  }
}

describe("browser service worker update lifecycle", () => {
  it("notifies immediately when reg.waiting exists at boot, posts SKIP_WAITING on apply, and reloads once on controllerchange", () => {
    const waiting = new FakeWorker("installed");
    const reg = new FakeRegistration();
    reg.waiting = waiting;
    const sw = new FakeContainer({ id: "old-sw" });
    const dispatched: WebUpdateHandle[] = [];
    let reloads = 0;

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: (h) => dispatched.push(h),
      reload: () => reloads++,
    });

    assert.equal(handle.ready, true);
    assert.equal(dispatched.length, 1);
    assert.equal(reloads, 0, "must not auto-reload before user clicks Reload");

    // Clicking Reload sends SKIP_WAITING once even on double click.
    handle.apply();
    handle.apply();
    assert.deepEqual(waiting.messages, [{ type: "SKIP_WAITING" }]);
    assert.equal(reloads, 0, "must wait for controllerchange before reloading");

    // controllerchange reloads exactly once even if fired multiple times.
    sw.emit("controllerchange");
    sw.emit("controllerchange");
    assert.equal(reloads, 1);

    dispose();
  });

  it("detects updates via updatefound -> installing -> installed when a controller exists", () => {
    const reg = new FakeRegistration();
    const sw = new FakeContainer({ id: "v1" });
    const dispatched: WebUpdateHandle[] = [];
    let reloads = 0;

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: (h) => dispatched.push(h),
      reload: () => reloads++,
    });

    assert.equal(handle.ready, false);
    assert.equal(dispatched.length, 0);

    const next = new FakeWorker("installing");
    reg.installing = next;
    reg.emit("updatefound");
    assert.equal(handle.ready, false);
    assert.equal(dispatched.length, 0);

    reg.installing = null;
    reg.waiting = next;
    next.setState("installed");
    assert.equal(handle.ready, true);
    assert.equal(dispatched.length, 1);
    assert.equal(reloads, 0);

    handle.apply();
    assert.deepEqual(next.messages, [{ type: "SKIP_WAITING" }]);
    sw.emit("controllerchange");
    assert.equal(reloads, 1);

    dispose();
  });

  it("does not prompt or reload on first install (no existing controller) or failed installs", () => {
    const reg = new FakeRegistration();
    const sw = new FakeContainer(null);
    const dispatched: WebUpdateHandle[] = [];
    let reloads = 0;

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: (h) => dispatched.push(h),
      reload: () => reloads++,
    });

    // First install: installing -> installed -> activated + clients.claim() controllerchange.
    const first = new FakeWorker("installing");
    reg.installing = first;
    reg.emit("updatefound");
    first.setState("installed");
    assert.equal(handle.ready, false);
    assert.equal(dispatched.length, 0);
    sw.controller = first;
    sw.emit("controllerchange");
    assert.equal(reloads, 0, "first-install clients.claim() must not reload");

    // Subsequent failed update (e.g. interrupted deploy -> redundant): no prompt.
    const broken = new FakeWorker("installing");
    reg.installing = broken;
    reg.emit("updatefound");
    broken.setState("redundant");
    assert.equal(handle.ready, false);
    assert.equal(dispatched.length, 0);
    assert.equal(reloads, 0);

    dispose();
  });

  it("watches an already-installing worker at attach time without duplicating listeners", () => {
    const installing = new FakeWorker("installing");
    const reg = new FakeRegistration();
    reg.installing = installing;
    const sw = new FakeContainer({ id: "v1" });
    const dispatched: WebUpdateHandle[] = [];

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: (h) => dispatched.push(h),
      reload: () => {},
    });

    // Even if updatefound fires again for the same installing worker, it is watched once.
    reg.emit("updatefound");
    reg.installing = null;
    reg.waiting = installing;
    installing.setState("installed");

    assert.equal(handle.ready, true);
    assert.equal(dispatched.length, 1);
    dispose();
  });

  it("does not auto-reload when another tab activates the waiting worker, but still reloads when this tab clicks apply", () => {
    const waiting = new FakeWorker("installed");
    const reg = new FakeRegistration();
    reg.waiting = waiting;
    const sw = new FakeContainer({ id: "v1" });
    let reloads = 0;

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: () => {},
      reload: () => reloads++,
    });

    // Another tab clicked Reload: waiting clears and controllerchange fires here.
    reg.waiting = null;
    sw.controller = waiting;
    sw.emit("controllerchange");
    assert.equal(reloads, 0, "must not reload mid-session without user click in this tab");

    // Later, user clicks Reload on this tab's toast.
    handle.apply();
    handle.apply();
    assert.equal(reloads, 1);
    dispose();
  });

  it("checks reg.update() after returning from background for >= 5 minutes and ignores short switches or offline errors", async () => {
    const reg = new FakeRegistration();
    const sw = new FakeContainer({ id: "v1" });
    const doc = new FakeDocument("visible");
    let clock = 1_000;

    const { dispose } = attachSwUpdate(reg, {
      sw,
      doc,
      now: () => clock,
      dispatch: () => {},
      reload: () => {},
    });

    // Short background switch (2 minutes): no update check.
    doc.setVisibility("hidden");
    clock += 2 * 60 * 1000;
    doc.setVisibility("visible");
    assert.equal(reg.updateCalls, 0);

    // Long background switch (>= 5 minutes): checks once.
    doc.setVisibility("hidden");
    clock += BACKGROUND_UPDATE_MS;
    doc.setVisibility("visible");
    assert.equal(reg.updateCalls, 1);

    // Offline rejection is swallowed cleanly.
    reg.rejectUpdate = true;
    doc.setVisibility("hidden");
    clock += BACKGROUND_UPDATE_MS + 1000;
    doc.setVisibility("visible");
    assert.equal(reg.updateCalls, 2);
    await Promise.resolve();

    dispose();
    assert.equal(reg.listenerCount("updatefound"), 0);
    assert.equal(sw.listenerCount("controllerchange"), 0);
    assert.equal(doc.listenerCount("visibilitychange"), 0);
  });

  it("resets applying when a waiting worker becomes redundant or a newer worker installs, and handles evicted waiting SW on apply", () => {
    const first = new FakeWorker("installed");
    const reg = new FakeRegistration();
    reg.waiting = first;
    const sw = new FakeContainer({ id: "v1" });
    const dispatched: WebUpdateHandle[] = [];
    let reloads = 0;

    const { handle, dispose } = attachSwUpdate(reg, {
      sw,
      dispatch: (h) => dispatched.push(h),
      reload: () => reloads++,
    });

    // User clicks Reload on first waiting worker, then that worker becomes redundant before controllerchange.
    handle.apply();
    assert.deepEqual(first.messages, [{ type: "SKIP_WAITING" }]);
    first.setState("redundant");
    reg.waiting = null;

    // A newer build finishes installing: notifyReady resets applying so user can apply the new worker.
    const second = new FakeWorker("installing");
    reg.installing = second;
    reg.emit("updatefound");
    reg.installing = null;
    reg.waiting = second;
    second.setState("installed");
    assert.equal(dispatched.length, 2);

    handle.apply();
    assert.deepEqual(second.messages, [{ type: "SKIP_WAITING" }]);
    assert.equal(reloads, 0);

    // If the waiting worker gets evicted while ready, clicking Reload recovers cleanly by reloading once.
    second.setState("redundant");
    reg.waiting = null;
    handle.apply();
    handle.apply();
    assert.equal(reloads, 1);

    dispose();
  });

  it("swallows synchronous throws from reg.update() on visibility resume", () => {
    const reg = new FakeRegistration();
    reg.update = () => {
      throw new Error("InvalidStateError");
    };
    const sw = new FakeContainer({ id: "v1" });
    const doc = new FakeDocument("visible");
    let clock = 1_000;

    const { dispose } = attachSwUpdate(reg, {
      sw,
      doc,
      now: () => clock,
      dispatch: () => {},
      reload: () => {},
    });

    doc.setVisibility("hidden");
    clock += BACKGROUND_UPDATE_MS + 500;
    assert.doesNotThrow(() => doc.setVisibility("visible"));

    dispose();
  });
});
