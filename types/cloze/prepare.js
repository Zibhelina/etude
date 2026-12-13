const blanks = [];
const source = String(fields.text ?? "");
let prefix = "⟦";
while (source.includes(prefix)) prefix += "#";
let text = "", start = 0;
for (let open = source.indexOf("{{"); open !== -1; open = source.indexOf("{{", start)) {
  // In x^{{{2}}} the outer braces belong to TeX. Keep balanced braces within the answer, too.
  while (source[open + 2] === "{") open++;
  let end = -1, depth = 0;
  for (let j = open + 2; j < source.length; j++) {
    if (source[j] === "{") {
      if (end !== -1 && source[j + 1] === "{") break;
      depth++;
    } else if (source[j] === "}") {
      // For fragments with an unmatched brace, keep the original first closing delimiter.
      if (source[j + 1] === "}") {
        if (!depth) { end = j; break; }
        if (end === -1) end = j;
      }
      if (depth) depth--;
    }
  }
  if (end === -1) break;
  const inner = source.slice(open + 2, end);
  const [ans, hint] = inner.split("::");
  const i = blanks.length;
  blanks.push({ answers: ans.split("|").map((s) => s.trim()).filter(Boolean), hint: hint?.trim() ?? "" });
  text += source.slice(start, open) + `${prefix}${i}⟧`;
  start = end + 2;
}
text += source.slice(start);
return {
  view: { text, prefix, blanks: blanks.map((b, i) => ({ id: i, hint: b.hint, size: Math.max(4, ...b.answers.map((a) => a.length)) })) },
  key: { answers: blanks.map((b) => b.answers), explanation: fields.explanation ?? "" },
};
