/**
 * Stamps a CSP script nonce onto every `<script>` tag in an HTML document while skipping HTML
 * comments and script bodies. Replaces any existing stale `nonce=` attribute on `<script>` tags so
 * sandboxed `srcDoc` frames inherit and satisfy the serverless page policy (`src/browser/csp-boot.js`).
 */
export function stampScriptNonce(html: string, nonce: string): string {
  if (!nonce) return html;
  const safeNonce = nonce.replace(/["'<>]/g, "");
  if (!safeNonce) return html;
  return html.replace(
    /(<!--[\s\S]*?(?:-->|$))|<script(\s[^>]*)?>([\s\S]*?(?:<\/script\s*>|$))/gi,
    (whole, comment, attrs = "", rest = "") => {
      if (comment) return comment;
      const cleaned = attrs.replace(/\s+nonce\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
      return `<script nonce="${safeNonce}"${cleaned}>${rest}`;
    },
  );
}

/** Reads the per-load CSP nonce installed by `src/browser/csp-boot.js` in serverless/mobile builds. */
export function currentFrameNonce(): string {
  return (globalThis as { __etudeFrameNonce?: string }).__etudeFrameNonce ?? "";
}
