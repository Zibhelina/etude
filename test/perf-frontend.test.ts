import test from "node:test";
import assert from "node:assert/strict";
import { beginShellMotion, isShellMoving, onShellMotion, pulseShellMotion } from "../web/src/lib/shell-motion.ts";

test("shell-motion: beginShellMotion interrupting pulseShellMotion settles cleanly without leaking", async () => {
  const seen: boolean[] = [];
  const off = onShellMotion((m) => seen.push(m));
  try {
    assert.equal(isShellMoving(), false);
    pulseShellMotion(40);
    assert.equal(isShellMoving(), true);

    // Grabbing a drag handle mid-pulse must not leak active state once both finish.
    const end = beginShellMotion();
    assert.equal(isShellMoving(), true);
    end();

    // Wait for pulse timer to finish.
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(isShellMoving(), false);
    assert.deepEqual(seen, [true, false]);

    // And holding longer than the pulse timer must stay true until end() is called.
    seen.length = 0;
    pulseShellMotion(20);
    const end2 = beginShellMotion();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(isShellMoving(), true);
    end2();
    assert.equal(isShellMoving(), false);
    assert.deepEqual(seen, [true, false]);
  } finally {
    off();
  }
});
