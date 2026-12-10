/** The language of a source file from its extension, lower-case and with the dot. */
export const EXTENSION_LANGUAGES: Readonly<Record<string, string>> = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".cs": "csharp",
  ".py": "python",
};
