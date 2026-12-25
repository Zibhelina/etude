import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { keyBetween, validKey } from "../src/core/fractional-index.ts";

const SEED = 20260421;

type Op =
  | { kind: "prepend" }
  | { kind: "append" }
  | { kind: "insert"; slot: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 2, arbitrary: fc.constant<Op>({ kind: "prepend" }) },
  { weight: 2, arbitrary: fc.constant<Op>({ kind: "append" }) },
  { weight: 6, arbitrary: fc.record({ kind: fc.constant<"insert">("insert"), slot: fc.integer({ min: 0, max: 1000 }) }) },
);

describe("fractional-index properties", () => {
  it("preserves strict lexicographic ordering and validKey() across arbitrary insertion sequences", async () => {
    await fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 80 }), (ops) => {
        const list: string[] = [];
        for (const op of ops) {
          let next: string;
          if (list.length === 0) {
            next = keyBetween(null, null);
            list.push(next);
          } else if (op.kind === "prepend") {
            next = keyBetween(null, list[0]);
            assert.ok(next < list[0], `expected ${next} < ${list[0]}`);
            list.unshift(next);
          } else if (op.kind === "append") {
            next = keyBetween(list[list.length - 1], null);
            assert.ok(list[list.length - 1] < next, `expected ${list[list.length - 1]} < ${next}`);
            list.push(next);
          } else {
            const idx = op.slot % (list.length + 1);
            const left = idx === 0 ? null : list[idx - 1];
            const right = idx === list.length ? null : list[idx];
            next = keyBetween(left, right);
            if (left !== null) assert.ok(left < next, `expected ${left} < ${next}`);
            if (right !== null) assert.ok(next < right, `expected ${next} < ${right}`);
            list.splice(idx, 0, next);
          }
          assert.ok(next.length > 0, "key must be non-empty");
          assert.equal(validKey(next), true, `generated key must satisfy validKey: ${next}`);
        }

        // Whole chain must remain strictly increasing with zero duplicates.
        for (let i = 1; i < list.length; i++) {
          assert.ok(list[i - 1] < list[i], `order violation at ${i}: ${list[i - 1]} >= ${list[i]}`);
        }
        assert.equal(new Set(list).size, list.length);
      }),
      { seed: SEED, numRuns: 150 },
    );
  });

  it("handles deep repeated bisection between adjacent keys without breaking ordering", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: 5, maxLength: 60 }),
        (chooseRight) => {
          let lo = keyBetween(null, null);
          let hi = keyBetween(lo, null);
          for (const goRight of chooseRight) {
            const mid = keyBetween(lo, hi);
            assert.ok(mid.length > 0);
            assert.equal(validKey(mid), true);
            assert.ok(lo < mid, `expected ${lo} < ${mid}`);
            assert.ok(mid < hi, `expected ${mid} < ${hi}`);
            if (goRight) lo = mid;
            else hi = mid;
          }
        },
      ),
      { seed: SEED + 1, numRuns: 150 },
    );
  });

  it("rejects reversed/equal pairs and invalid keys cleanly", async () => {
    await fc.assert(
      fc.property(
        fc.array(opArb, { minLength: 2, maxLength: 20 }),
        fc.string({ minLength: 0, maxLength: 16 }),
        (ops, garbage) => {
          const keys: string[] = [keyBetween(null, null)];
          for (const op of ops) {
            const prev = keys[keys.length - 1];
            keys.push(op.kind === "prepend" ? keyBetween(null, keys[0]) : keyBetween(prev, null));
            keys.sort();
          }
          const a = keys[0];
          const b = keys[keys.length - 1];
          assert.throws(() => keyBetween(a, a));
          if (a < b) assert.throws(() => keyBetween(b, a));
          if (!validKey(garbage)) {
            assert.throws(() => keyBetween(garbage, null));
            assert.throws(() => keyBetween(null, garbage));
          }
        },
      ),
      { seed: SEED + 2, numRuns: 120 },
    );

    // Explicit boundary checks for smallest/largest integer heads, trailing zeros, and non-string inputs.
    const smallest = "A" + "0".repeat(26);
    const largest = "z" + "z".repeat(26);
    assert.equal(validKey(null), false);
    assert.equal(validKey(123), false);
    assert.equal(validKey(""), false);
    assert.equal(validKey(smallest), false);
    assert.equal(validKey("a00"), false);
    assert.equal(validKey("a0!"), false);
    assert.equal(validKey("a"), false);
    assert.equal(validKey("A" + "0".repeat(26) + "1"), true);
    assert.equal(validKey(largest), true);

    const beforeSmallestFrac = keyBetween(null, smallest + "1");
    assert.ok(beforeSmallestFrac < smallest + "1" && validKey(beforeSmallestFrac));
    const afterLargest = keyBetween(largest, null);
    assert.ok(largest < afterLargest && validKey(afterLargest));
    const afterZ = keyBetween("Z" + "z".repeat(1), null);
    assert.equal(afterZ, "a0");
    const beforeA0 = keyBetween(null, "a0");
    assert.equal(beforeA0, "Zz");
    const betweenBoundary = keyBetween("Zz", "a0");
    assert.ok("Zz" < betweenBoundary && betweenBoundary < "a0" && validKey(betweenBoundary));
    const beforeA05 = keyBetween(null, "a05");
    assert.equal(beforeA05, "a0");
    assert.equal(keyBetween("az", null), "b00");
    assert.equal(keyBetween(null, "b00"), "az");
    assert.equal(keyBetween("Z0", null), "Z1");
    assert.equal(keyBetween(null, "Z0"), "Yzz");
    assert.equal(keyBetween("Yzz", null), "Z0");
    assert.throws(() => keyBetween(null, "A" + "0".repeat(24)));
    assert.throws(() => keyBetween(null, smallest));
  });
});
