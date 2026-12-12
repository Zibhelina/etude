// Runs user-authored JavaScript (generators, prepare and grade scripts) in QuickJS,
// with no host access, a memory cap and a time limit. Only JSON crosses the boundary.
import { getQuickJS, newQuickJSWASMModule, shouldInterruptAfterDeadline, type QuickJSWASMModule } from "quickjs-emscripten";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let quickjs: QuickJSWASMModule | null = null;
/** A fresh module on its way, after the last one had to be dropped (see dropModule). */
let replacing: Promise<QuickJSWASMModule> | null = null;

export async function initSandbox() {
  quickjs ??= await (replacing ?? getQuickJS());
}

/**
 * A script that overflows the stack leaves QuickJS unable to free its runtime ("Aborted(Assertion failed:
 * list_empty(&rt->gc_obj_list))"), and that runtime's memory stays in the module: a handful of them and every later
 * script fails until the app restarts. So a module that aborted once is dropped (its memory goes with it) and a new one
 * is made; scripts that run in the meantime get a ScriptError saying so.
 */
function dropModule() {
  quickjs = null;
  replacing ??= newQuickJSWASMModule().then((m) => {
    quickjs = m;
    replacing = null;
    return m;
  });
  replacing.catch(() => (replacing = null));
}

export class ScriptError extends Error {
  readonly where: string;
  constructor(message: string, where: string) {
    super(`${where}: ${message}`);
    this.where = where;
  }
}

/** Helpers every script can use. Kept small, pure and deterministic. */
const PRELUDE = String.raw`
function __mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function __makeRng(seed) {
  const next = __mulberry32(seed);
  const rng = {
    seed,
    next,
    int: (min, max) => Math.floor(next() * (max - min + 1)) + min,
    float: (min, max, d = 2) => Number((min + next() * (max - min)).toFixed(d)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    },
    bool: (p = 0.5) => next() < p,
  };
  return rng;
}
const std = {
  /** Lowercase, trim, collapse whitespace, drop trailing punctuation. */
  normalize(s) {
    return String(s ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[.!?;:,]+$/, "").trim();
  },
  looseEqual(a, b) { return std.normalize(a) === std.normalize(b); },
  /** Parses "1.5", "1,5", "3e-3", "1/8", "2*10^3", "(1+2)/4", "-2^2", "05". Returns NaN when it can't. */
  parseNumber(input) {
    let s = String(input ?? "").trim().replace(/\s+/g, "");
    if (!s) return NaN;
    if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(",", ".");
    s = s.replace(/×|x(?=\d)/g, "*").replace(/\*\*/g, "^").replace(/−/g, "-");
    if (!/^[0-9eE+\-*/^().]+$/.test(s)) return NaN;
    let i = 0, depth = 0;
    const NUM = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
    const expr = () => {
      let v = term();
      while (i < s.length && (s[i] === "+" || s[i] === "-")) {
        const op = s[i++];
        const r = term();
        v = op === "+" ? v + r : v - r;
      }
      return v;
    };
    const term = () => {
      let v = unary();
      while (i < s.length && (s[i] === "*" || s[i] === "/")) {
        const op = s[i++];
        const r = unary();
        v = op === "*" ? v * r : v / r;
      }
      return v;
    };
    const unary = () => {
      if (++depth > 100) return NaN;
      try {
        if (s[i] === "+") { i++; return unary(); }
        if (s[i] === "-") { i++; return -unary(); }
        return power();
      } finally { depth--; }
    };
    const power = () => {
      const base = atom();
      if (!Number.isFinite(base)) return NaN;
      if (i < s.length && s[i] === "^") {
        i++;
        return Math.pow(base, powerExp());
      }
      return base;
    };
    const powerExp = () => {
      if (++depth > 100) return NaN;
      try {
        if (s[i] === "+") { i++; return powerExp(); }
        if (s[i] === "-") { i++; return -powerExp(); }
        return power();
      } finally { depth--; }
    };
    const atom = () => {
      if (++depth > 100) return NaN;
      try {
        if (s[i] === "(") {
          i++;
          const v = expr();
          if (s[i] !== ")") return NaN;
          i++;
          return v;
        }
        const m = NUM.exec(s.slice(i));
        if (!m) return NaN;
        i += m[0].length;
        return Number(m[0]);
      } finally { depth--; }
    };
    const v = expr();
    return i === s.length && typeof v === "number" && Number.isFinite(v) ? v : NaN;
  },
  /** Relative tolerance check with an absolute floor for answers near zero. */
  within(value, target, tolerance = 0.01) {
    if (!Number.isFinite(value) || !Number.isFinite(target)) return false;
    const diff = Math.abs(value - target);
    return diff <= Math.abs(target) * tolerance || diff <= 1e-12;
  },
  /** Length of the longest increasing subsequence of positions (order partial credit). */
  lis(seq) {
    const tails = [];
    for (const x of seq) {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < x) lo = m + 1; else hi = m; }
      tails[lo] = x;
    }
    return tails.length;
  },
  round(x, digits = 3) {
    if (!Number.isFinite(x) || x === 0) return x;
    const d = Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(x))));
    return Number(x.toFixed(Math.min(d, 15)));
  },
};
`;

/**
 * `std.math` is the same module the card runtime uses (runtime/mathexpr.js), so a card's live
 * preview and its grader agree. It is only compiled into scripts that mention it.
 */
const MATH_PRELUDE = (() => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "runtime", "mathexpr.js"), "utf8");
  return src
    .replace(/^export default .*$/m, "")
    .replace(/^export const math =/m, "const __math =")
    .replace(/^export (class|function|const) /gm, "$1 ");
})();
const usesMath = (body: string) => /\bstd\.math\b|\bstd\[["']math["']\]/.test(body);

export interface RunOptions {
  /** Function parameter names, bound in order to `args`. `rng` is created from `seed` when listed. */
  params: string[];
  args: Record<string, unknown>;
  seed?: number;
  clock?: string;
  timeoutMs?: number;
  where: string;
}

/** Runs `body` as the body of `function (...params)` and returns its JSON-serializable result. */
export function runScript<T = unknown>(body: string, opts: RunOptions): T {
  if (!quickjs && replacing) throw new ScriptError("the script sandbox is restarting after a script overflowed its stack; try again", opts.where);
  if (!quickjs) throw new Error("sandbox not initialised; call initSandbox() first");
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(64 * 1024 * 1024);
  // Small enough that QuickJS stops a runaway recursion itself (InternalError) before the host's own stack runs out,
  // which would unwind through the module and leave it broken; still over a thousand levels of honest recursion.
  runtime.setMaxStackSize(256 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + (opts.timeoutMs ?? 500)));
  const ctx = runtime.newContext();
  let broken = false;
  try {
    const bindings = opts.params
      .map((p) => (p === "rng" ? `__makeRng(${Number(opts.seed ?? 1) >>> 0})` : `__args[${JSON.stringify(p)}]`))
      .join(", ");
    const source = `${PRELUDE}${usesMath(body) ? `\n{\n${MATH_PRELUDE}\nstd.math = __math;\n}\n` : ""}
const __args = ${JSON.stringify(opts.args ?? {})};
${opts.clock ? `const __RealDate = Date; const __clock = ${JSON.stringify(opts.clock)}; globalThis.Date = class extends __RealDate { constructor(...a) { super(...(a.length ? a : [__clock])); } static now() { return new __RealDate(__clock).getTime(); } }; Math.random = __makeRng(${Number(opts.seed ?? 1) >>> 0}).next;` : ""}
const __fn = function (${opts.params.join(", ")}) {
${body}
};
JSON.stringify(__fn(${bindings}) ?? null);`;
    let result;
    try {
      result = ctx.evalCode(source, `${opts.where}.js`);
    } catch (e) {
      // The host's stack ran out inside the module (or something else went wrong in it): it can't be trusted after.
      broken = true;
      throw new ScriptError(e instanceof RangeError ? "stack overflow" : String((e as Error)?.message ?? e), opts.where);
    }
    if (result.error) {
      const err = ctx.dump(result.error) as { message?: string; name?: string } | string;
      result.error.dispose();
      const msg = typeof err === "string" ? err : `${err?.name ?? "Error"}: ${err?.message ?? JSON.stringify(err)}`;
      throw new ScriptError(msg === "InternalError: interrupted" ? "timed out" : msg, opts.where);
    }
    const text = ctx.getString(result.value);
    result.value.dispose();
    return (text === "undefined" ? null : JSON.parse(text)) as T;
  } finally {
    // An abort here mustn't replace the script's own result or error: the module goes, the answer stands.
    try {
      ctx.dispose();
      runtime.dispose();
    } catch {
      broken = true;
    }
    if (broken) dropModule();
  }
}

/** Checks that a script body compiles, without running it. */
export function checkSyntax(body: string, params: string[], where: string): string | null {
  try {
    runScript(`return 0; ${"\n"}function __check(${params.join(", ")}) {\n${body}\n}`, { params: [], args: {}, where });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
