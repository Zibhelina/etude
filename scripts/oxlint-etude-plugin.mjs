import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = JSON.parse(readFileSync(resolve(ROOT, "scripts/oxlint-ratchet-baseline.json"), "utf8"));
const NODE_BUILTINS = new Set(builtinModules.map((m) => m.replace(/^node:/, "")));

function relPath(filename) {
  if (!filename || filename === "<input>" || filename === "<text>") return "";
  return relative(ROOT, resolve(filename)).replaceAll("\\", "/");
}

function isForbiddenMainTarget(fromRel, spec) {
  if (typeof spec !== "string" || !spec) return false;
  if (spec.startsWith("node:") || spec === "electron" || spec.startsWith("electron/")) return true;
  // `src/browser/worker-core.ts` intentionally loads the npm `buffer` browser polyfill.
  if (!(fromRel === "src/browser/worker-core.ts" && spec === "buffer")) {
    const bareRoot = spec.split("/")[0];
    if (NODE_BUILTINS.has(spec) || NODE_BUILTINS.has(bareRoot)) return true;
  }
  if (/^(?:desktop|src\/server)(?:\/|$)/.test(spec)) return true;
  if (spec.startsWith(".")) {
    const resolved = relative(ROOT, resolve(dirname(resolve(ROOT, fromRel)), spec)).replaceAll("\\", "/");
    if (fromRel === "src/browser/worker-core.ts" && resolved === "src/server/app.ts") return false;
    if (resolved === "desktop" || resolved.startsWith("desktop/") || resolved === "src/server" || resolved.startsWith("src/server/")) {
      return true;
    }
  }
  return false;
}

function isRendererFile(rel) {
  if (rel.startsWith("web/src/")) return true;
  if (!rel.startsWith("src/browser/")) return false;
  if (rel === "src/browser/vite.config.ts") return false;
  if (rel.startsWith("src/browser/tools/") || rel.startsWith("src/browser/shims/")) return false;
  return true;
}

function isTypeOnlyModuleDecl(node) {
  if (node.type === "ImportDeclaration") {
    if (node.importKind === "type") return true;
    return node.specifiers?.length > 0 && node.specifiers.every((s) => s.type === "ImportSpecifier" && s.importKind === "type");
  }
  if (node.type === "ExportAllDeclaration") return node.exportKind === "type";
  if (node.type === "ExportNamedDeclaration") {
    if (node.exportKind === "type") return true;
    return node.specifiers?.length > 0 && node.specifiers.every((s) => s.type === "ExportSpecifier" && s.exportKind === "type");
  }
  return false;
}

const noEmptyCatchRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow silent empty catch blocks without error handling or an explanatory comment.",
    },
    messages: {
      emptyCatch:
        "Empty catch block hides failures silently and breaks root-cause debugging. Handle or report the error, narrow the failure path, or add a brief comment inside the catch block explaining why ignoring it is safe.",
    },
  },
  create(context) {
    const rel = relPath(context.filename);
    const allowed = BASELINE.noEmptyCatch[rel] ?? 0;
    let seen = 0;
    return {
      CatchClause(node) {
        if (!node.body || node.body.type !== "BlockStatement") return;
        const onlyEmptyStmts = node.body.body.every((stmt) => stmt.type === "EmptyStatement");
        if (!onlyEmptyStmts) return;
        const inner = context.sourceCode.getText(node.body).slice(1, -1).replace(/;/g, "").trim();
        if (inner.length > 0) return;
        seen++;
        if (seen > allowed) {
          context.report({ node: node.body, messageId: "emptyCatch" });
        }
      },
    };
  },
};

const noMainInRendererRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow importing Electron main, server, or Node built-in modules from renderer/browser code.",
    },
    messages: {
      mainInRenderer:
        "Renderer/browser code cannot import main-process, server, or Node built-in module '{{spec}}'. Renderer bundles run without Node or Electron main APIs; call the backend through web/src/lib/api/ or desktop IPC through window.etudeDesktop.",
    },
  },
  create(context) {
    const rel = relPath(context.filename);
    if (!isRendererFile(rel)) return {};
    const check = (node, spec) => {
      if (isForbiddenMainTarget(rel, spec)) {
        context.report({ node, messageId: "mainInRenderer", data: { spec } });
      }
    };
    return {
      ImportDeclaration(node) {
        if (!isTypeOnlyModuleDecl(node)) check(node.source, node.source?.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source && !isTypeOnlyModuleDecl(node)) check(node.source, node.source.value);
      },
      ExportAllDeclaration(node) {
        if (node.source && !isTypeOnlyModuleDecl(node)) check(node.source, node.source.value);
      },
      ImportExpression(node) {
        if (node.source?.type === "Literal" && typeof node.source.value === "string") {
          check(node.source, node.source.value);
        }
      },
      CallExpression(node) {
        if (
          node.callee?.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments?.length >= 1 &&
          node.arguments[0]?.type === "Literal" &&
          typeof node.arguments[0].value === "string"
        ) {
          check(node.arguments[0], node.arguments[0].value);
        }
      },
    };
  },
};

const noHardcodedTimeoutHackRule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow setTimeout(..., 0) and implicit-zero 1-arg setTimeout(fn) timing hacks in web renderer code.",
    },
    messages: {
      timeoutZero:
        "Avoid setTimeout(..., 0) or 1-arg setTimeout(fn) in renderer code; zero-delay timers mask React render, focus, and layout races and cause flaky UI behavior. Synchronize with React effects/ref callbacks, queueMicrotask, requestAnimationFrame, or explicit DOM events instead.",
    },
  },
  create(context) {
    const rel = relPath(context.filename);
    if (!rel.startsWith("web/src/")) return {};
    const allowed = BASELINE.noHardcodedTimeoutHack[rel] ?? 0;
    let seen = 0;
    return {
      CallExpression(node) {
        const callee = node.callee;
        const isSetTimeout =
          (callee.type === "Identifier" && callee.name === "setTimeout") ||
          (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" && callee.property.name === "setTimeout");
        if (!isSetTimeout || node.arguments.length === 0) return;
        const isImplicitZero = node.arguments.length === 1;
        const isExplicitZero = node.arguments.length >= 2 && node.arguments[1].type === "Literal" && node.arguments[1].value === 0;
        if (!isImplicitZero && !isExplicitZero) return;
        seen++;
        if (seen > allowed) {
          context.report({ node, messageId: "timeoutZero" });
        }
      },
    };
  },
};

export default {
  meta: { name: "etude" },
  rules: {
    "no-empty-catch": noEmptyCatchRule,
    "no-main-in-renderer": noMainInRendererRule,
    "no-hardcoded-timeout-hack": noHardcodedTimeoutHackRule,
  },
};
