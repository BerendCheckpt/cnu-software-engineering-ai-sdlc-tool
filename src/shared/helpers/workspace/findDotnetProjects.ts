import { readdirSync } from "node:fs";
import path from "node:path";
import { AISDLC_DIR } from "../../constants/workspace/AISDLC_DIR.js";

const SKIPPED_FOLDERS = new Set(["node_modules", "bin", "obj", ".git", AISDLC_DIR]);

/** The `.csproj` files in `folder` and up to `depth` folders below it, outside build output and dependencies. */
export function findDotnetProjects(folder: string, depth: number): string[] {
  const entries = readdirSync(folder, { withFileTypes: true });
  const here = entries.filter((e) => e.isFile() && e.name.endsWith(".csproj")).map((e) => path.join(folder, e.name));
  if (depth === 0) return here;
  const below = entries
    .filter((e) => e.isDirectory() && !SKIPPED_FOLDERS.has(e.name))
    .flatMap((e) => findDotnetProjects(path.join(folder, e.name), depth - 1));
  return [...here, ...below];
}
