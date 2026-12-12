const given = Array.isArray(answer) ? answer : [answer];
const UNIT_ATOM = "[a-zA-Zµμ°ΩωÅ%]+(?:\\^-?\\d+|[⁻⁰¹²³⁴-⁹]+)?";
const FALLBACK_UNIT = new RegExp(`\\s*${UNIT_ATOM}(?:[/*·⋅]${UNIT_ATOM})*$`);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const parts = key.parts.map((p, i) => {
  let raw = String(given[i] ?? "").trim();
  const unit = typeof p.unit === "string" ? p.unit.trim() : "";
  if (unit) raw = raw.replace(new RegExp(`\\s*${escRe(unit)}$`, "i"), "");
  raw = raw.replace(FALLBACK_UNIT, (m) => (/^\s*e(?:\^|$)/i.test(m) ? m : ""));
  const value = std.parseNumber(raw);
  return { given: given[i] ?? "", value: Number.isFinite(value) ? value : null, correct: std.within(value, p.answer, p.tolerance) };
});
const score = parts.filter((p) => p.correct).length / parts.length;
return { score, details: { parts } };
