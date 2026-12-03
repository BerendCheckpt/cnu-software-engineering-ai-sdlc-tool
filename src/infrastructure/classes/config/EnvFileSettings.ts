import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ISettingsFile } from "../../../ports/interfaces/config/ISettingsFile.js";

const NAME = /^[A-Z_][A-Z0-9_]*$/;

/** The git-ignored `.env` in aisdlc's home. Its line endings are kept; values are never logged. */
export class EnvFileSettings implements ISettingsFile {
  constructor(private readonly file: string) {}

  set(name: string, value: string): void {
    if (!NAME.test(name)) throw new Error(`Not a setting name: ${name}`);
    if (/[\r\n]/.test(value)) throw new Error(`The value for ${name} must be one line.`);
    const text = existsSync(this.file) ? readFileSync(this.file, "utf8") : "";
    const newline = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text === "" ? [] : text.split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    const entry = `${name}=${value}`;
    const at = lines.findIndex((line) => line.startsWith(`${name}=`));
    if (at >= 0) lines[at] = entry;
    else lines.push(entry);
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, lines.join(newline) + newline);
  }
}
