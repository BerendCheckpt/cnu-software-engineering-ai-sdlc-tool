// aisdlc TypeScript profile (ADR 0014): typescript-eslint strict and stylistic, type-checked. Every message blocks.
// Managed in aisdlc config/quality/profiles/typescript; extend it in eslint.config.mjs, never weaken it.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

// Node's globals, for JavaScript only: TypeScript files get them from @types/node, and typescript-eslint switches
// no-undef off there. Without them every process, Buffer or console in a .js/.mjs file is "not defined", and the
// rule stops finding real typos. Listed here rather than taken from the `globals` package, so no repository needs
// another devDependency.
const NODE_GLOBALS = Object.fromEntries([
  "process", "Buffer", "console", "global", "URL", "URLSearchParams", "AbortController", "AbortSignal",
  "fetch", "Headers", "Request", "Response", "FormData", "Blob", "File", "TextEncoder", "TextDecoder",
  "structuredClone", "queueMicrotask", "setTimeout", "clearTimeout", "setInterval", "clearInterval",
  "setImmediate", "clearImmediate", "performance", "crypto", "Event", "EventTarget", "atob", "btoa",
].map((name) => [name, "readonly"]));
const COMMONJS_GLOBALS = Object.fromEntries(
  ["require", "module", "exports", "__dirname", "__filename"].map((name) => [name, "readonly"]));

export default tseslint.config(
  { ignores: ["**/node_modules/", "**/dist/", "**/coverage/", ".aisdlc/", "eslint.config.mjs", "eslint.config.aisdlc.mjs"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: process.cwd() } },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    // == and != convert types first (0 == "" is true). Always === and !==, also against null.
    rules: { eqeqeq: ["error", "always"] },
  },
  { files: ["**/*.js", "**/*.mjs", "**/*.cjs"], ...tseslint.configs.disableTypeChecked },
  { files: ["**/*.js", "**/*.mjs", "**/*.cjs"], languageOptions: { globals: NODE_GLOBALS } },
  { files: ["**/*.cjs"], languageOptions: { globals: COMMONJS_GLOBALS } },
);
