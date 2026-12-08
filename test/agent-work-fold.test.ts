import { test } from "node:test";
import assert from "node:assert/strict";
import { foldWorkBlocks, type FoldableBlock } from "../web/src/components/agent/work-fold.ts";

const b = (kind: string, key: string): FoldableBlock => ({ kind, key });

const shape = (segs: ReturnType<typeof foldWorkBlocks>) =>
  segs.map((s) => (s.kind === "work" ? `work(${s.blocks.map((x) => x.key).join(",")})` : s.block.key));

test("folds a classic leading run of thoughts and tools above the answer", () => {
  const segs = foldWorkBlocks([b("thought", "h0"), b("tools", "g1"), b("thought", "h2"), b("tools", "g3"), b("thought", "h4"), b("text", "t5")]);
  assert.deepEqual(shape(segs), ["work(h0,g1,h2,g3,h4)", "t5"]);
});

test("keeps a partial answer outside the fold when more tools run afterward", () => {
  const segs = foldWorkBlocks([
    b("thought", "h0"),
    b("tools", "g1"),
    b("thought", "h2"),
    b("text", "t3"),
    b("thought", "h4"),
    b("text", "t5"),
    b("thought", "h6"),
    b("tools", "g7"),
    b("text", "t8"),
  ]);
  assert.deepEqual(shape(segs), ["work(h0,g1,h2)", "t3", "h4", "t5", "work(h6,g7)", "t8"]);
});

test("preserves chronological order for steered turns with tools before and after the steer", () => {
  const segs = foldWorkBlocks([
    b("tools", "g0"),
    b("text", "t1"),
    b("steer", "s2"),
    b("text", "t3"),
    b("thought", "h4"),
    b("tools", "g5"),
    b("steer", "s6"),
    b("thought", "h7"),
    b("text", "t8"),
  ]);
  assert.deepEqual(shape(segs), ["work(g0)", "t1", "s2", "t3", "work(h4,g5)", "s6", "h7", "t8"]);
});

test("leaves a single thought or standalone navigation row unwrapped", () => {
  assert.deepEqual(shape(foldWorkBlocks([b("thought", "h0"), b("text", "t1")])), ["h0", "t1"]);
  assert.deepEqual(shape(foldWorkBlocks([b("ui", "u0"), b("text", "t1")])), ["u0", "t1"]);
  assert.deepEqual(shape(foldWorkBlocks([b("thought", "h0"), b("ui", "u1"), b("text", "t2")])), ["h0", "u1", "t2"]);
});

test("folds multiple consecutive thoughts even without tool calls", () => {
  const segs = foldWorkBlocks([b("thought", "h0"), b("thought", "h1"), b("text", "t2")]);
  assert.deepEqual(shape(segs), ["work(h0,h1)", "t2"]);
});

test("folds navigation rows together with adjacent tool calls", () => {
  const segs = foldWorkBlocks([b("tools", "g0"), b("ui", "u1"), b("text", "t2")]);
  assert.deepEqual(shape(segs), ["work(g0,u1)", "t2"]);
});

test("folds trailing tool runs on a stopped reply without hiding earlier text", () => {
  const segs = foldWorkBlocks([b("tools", "g0"), b("text", "t1"), b("thought", "h2"), b("tools", "g3")]);
  assert.deepEqual(shape(segs), ["work(g0)", "t1", "work(h2,g3)"]);
});
