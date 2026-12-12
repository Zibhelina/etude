// The source string is authoritative. Guided edits replace just one range, never
// round-trip an entire Markdown document through a more limited representation.
export interface Blank {
  answers: string[];
  hint: string;
}
export interface BlankRange extends Blank {
  from: number;
  to: number;
}

/** A strict subset of types/cloze/prepare.js. null means edit the original source. */
export function parseCloze(text: string): BlankRange[] | null {
  const blanks: BlankRange[] = [];
  let pos = 0;
  for (;;) {
    const from = text.indexOf("{{", pos);
    if (text.slice(pos, from < 0 ? undefined : from).includes("}}")) return null;
    if (from < 0) return blanks;
    const end = text.indexOf("}}", from + 2);
    if (end < 0 || text[end + 2] === "}" || text[from - 1] === "\\") return null;
    const inner = text.slice(from + 2, end);
    if (/[{}\r\n]/.test(inner) || /^\s*c\d+::/i.test(inner)) return null;
    const [raw, hint, ...extra] = inner.split("::");
    const answers = raw.split("|");
    if (extra.length || answers.some((a) => !a.trim()) || (hint !== undefined && !hint.trim())) return null;
    pos = end + 2;
    blanks.push({ from, to: pos, answers, hint: hint ?? "" });
  }
}

/** There is no escape syntax for delimiters. Reject anything that changes meaning. */
export function serializeBlank({ answers, hint }: Blank): string | null {
  const source = `{{${answers.join("|")}${hint ? `::${hint}` : ""}}}`;
  const parsed = parseCloze(source);
  if (parsed?.length !== 1 || parsed[0].hint !== hint || parsed[0].answers.length !== answers.length ||
      answers.some((answer, i) => parsed[0].answers[i] !== answer)) return null;
  return source;
}

export function makeBlank(text: string, from: number, to: number) {
  const selected = text.slice(from, to);
  const answer = selected.trim();
  const insert = serializeBlank({ answers: [answer], hint: "" });
  if (!insert) return null;
  // Word selection on touch often includes the following space.
  from += selected.indexOf(answer);
  to = from + answer.length;
  if (!parseCloze(text.slice(0, from) + insert + text.slice(to))) return null;
  return { from, to, insert };
}
