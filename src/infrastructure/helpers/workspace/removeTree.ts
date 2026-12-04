import { readdirSync, rmdirSync, unlinkSync } from "node:fs";
import path from "node:path";

/**
 * Deletes a folder by unlinking each entry, without a shell. Links are removed, never followed, so nothing outside
 * `folder` is touched. This also removes the Linux symlinks a container leaves on a Windows mount, which `rmSync`
 * cannot stat. A link to a folder that `unlink` refuses is removed with `rmdir`.
 */
export function removeTree(folder: string): void {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      removeTree(full);
      continue;
    }
    try {
      unlinkSync(full);
    } catch {
      rmdirSync(full);
    }
  }
  rmdirSync(folder);
}
