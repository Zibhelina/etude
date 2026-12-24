import { memo, useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

export interface CourseMathProps {
  tex: string;
  display?: boolean;
  className?: string;
}

export const CourseMath = memo(function CourseMath({ tex, display = false, className }: CourseMathProps) {
  const html = useMemo(
    () =>
      katex.renderToString(tex, {
        displayMode: display,
        throwOnError: false,
        strict: "ignore",
        trust: false,
        maxSize: 50,
        maxExpand: 500,
      }),
    [tex, display],
  );

  if (display) {
    return (
      <div
        className={className ? `cw-math cw-math-display ${className}` : "cw-math cw-math-display"}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className={className ? `cw-math ${className}` : "cw-math"}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

interface TextToken {
  kind: "text" | "inline" | "display";
  value: string;
}

function tokenizeMathText(input: string): TextToken[] {
  const tokens: TextToken[] = [];
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: "text", value: input.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ kind: "display", value: match[1].trim() });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: "inline", value: match[2].trim() });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < input.length) {
    tokens.push({ kind: "text", value: input.slice(lastIndex) });
  }

  return tokens;
}

export const InlineMathText = memo(function InlineMathText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const tokens = useMemo(() => tokenizeMathText(text), [text]);

  return (
    <span className={className}>
      {tokens.map((tok, i) => {
        if (tok.kind === "text") return <span key={i}>{tok.value}</span>;
        return <CourseMath key={i} tex={tok.value} display={tok.kind === "display"} />;
      })}
    </span>
  );
});
