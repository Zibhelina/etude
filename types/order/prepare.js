const steps = fields.steps.map((text, i) => ({ id: "s" + i, text }));
let shown = rng.shuffle(steps);
// Never start already solved.
for (let tries = 0; shown.length > 1 && shown.every((s, i) => s.id === steps[i].id); tries++) {
  shown = tries < 5 ? rng.shuffle(steps) : [...shown.slice(1), shown[0]];
}
return {
  view: { prompt: fields.prompt, blocks: shown },
  key: { order: steps.map((s) => s.id), steps: steps.map((s) => s.text), explanation: fields.explanation ?? "" },
};
