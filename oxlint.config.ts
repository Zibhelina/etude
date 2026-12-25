import { defineConfig } from "oxlint";

export default defineConfig({
  ignorePatterns: [
    "**/node_modules/**", "**/dist/**", "dist-browser/**", "src/browser/gen/**", "web/.dist-*/**",
    // Prebuilt widget bundles, not their source.
    "web/public/etude-widgets/manim-runtime.js", "site/etudim/engine.js",
  ],
  categories: { correctness: "error" },
  jsPlugins: [
    { name: "quality", specifier: "@nkzw/oxlint-config/quality/index.js" },
    { name: "etude", specifier: "./scripts/oxlint-etude-plugin.mjs" },
  ],
  rules: {
    // Custom Etude architectural and reliability guardrails.
    "etude/no-empty-catch": "error",
    "etude/no-main-in-renderer": "error",
    "etude/no-hardcoded-timeout-hack": "error",
    // Guard against widening and re-asserting a value without banning open dictionaries at API boundaries.
    "quality/no-widen-then-assert": "error",
    "quality/no-unknown-type-aliases": "error",
    "quality/no-reflect-get": "error",
    "quality/no-reflect-apply": "error",
    "quality/no-reduce-accumulator-copy": "error",
    "oxc/no-accumulating-spread": "error",
    "typescript/ban-ts-comment": "error",
    "typescript/no-confusing-non-null-assertion": "error",
    "typescript/no-empty-object-type": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "typescript/no-unsafe-function-type": "error",

    "no-control-regex": "off", // Sanitizers and template placeholders deliberately match control bytes.
    "no-useless-escape": "off", // Keep paired brackets escaped symmetrically in character classes.
    "no-unused-expressions": "off", // Compact branches use comma expressions for multiple side effects.
    "no-unused-vars": ["error", {
      argsIgnorePattern: "^_",
      varsIgnorePattern: "^_",
      caughtErrorsIgnorePattern: "^_",
      ignoreRestSiblings: true,
    }],
    "unicorn/no-new-array": "off", // Fixed-size buffers are allocated by length.
    "unicorn/no-useless-spread": "off", // Snapshot iterators before mutating their collections.
    "unicorn/no-useless-fallback-in-spread": "off", // Optional object defaults document merge semantics.
    "unicorn/prefer-string-starts-ends-with": "off", // Anchored regexes also accept non-string inputs.
  },
  overrides: [
    {
      files: ["test/**"],
      rules: {
        "typescript/no-this-alias": "off", // Test doubles capture the receiver for callbacks.
        "no-restricted-properties": ["error",
          { object: "mock", property: "module", message: "Inject the dependency instead of replacing the module." },
          { object: "test", property: "only" }, { object: "describe", property: "only" }, { object: "it", property: "only" },
        ],
      },
    },
    {
      files: ["web/src/**/*.{ts,tsx}", "site/**/*.tsx"],
      plugins: ["typescript", "unicorn", "oxc", "react"],
      rules: { "react/rules-of-hooks": "error", "react/jsx-no-duplicate-props": "error" },
    },
  ],
});
