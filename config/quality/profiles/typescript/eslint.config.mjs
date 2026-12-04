// aisdlc TypeScript profile (ADR 0014): typescript-eslint strict and stylistic, type-checked. Every message blocks.
// Managed in aisdlc config/quality/profiles/typescript; extend it in eslint.config.mjs, never weaken it.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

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
);
