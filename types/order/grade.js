const given = Array.isArray(answer) ? answer : [];
if (!key.order.length) return { score: null, details: { inOrder: [] } };
const pos = new Map(key.order.map((id, i) => [id, i]));
const seq = given.filter((id) => pos.has(id)).map((id) => pos.get(id));
const exact = given.length === key.order.length && given.every((id, i) => id === key.order[i]);
// Longest increasing subsequence: the blocks that are already in a correct relative order.
const tails = [], prev = [], idx = [];
seq.forEach((x, i) => {
  let lo = 0, hi = tails.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; }
  tails[lo] = x; idx[lo] = i; prev[i] = lo > 0 ? idx[lo - 1] : -1;
});
const run = [];
for (let i = idx[tails.length - 1]; i !== undefined && i >= 0; i = prev[i]) run.unshift(key.order[seq[i]]);
const score = tails.length / key.order.length;
return { score: exact ? 1 : Math.min(score, 0.9), details: { inOrder: run } };
