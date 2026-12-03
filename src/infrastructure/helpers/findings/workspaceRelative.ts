import path from "node:path";
import { MOUNT } from "../../constants/process/MOUNT.js";

/** A tool's file path as a forward-slash path inside the workspace: container (`/work/...`) or host paths alike. */
export function workspaceRelative(file: string, workspace: string): string {
  const slashed = file.replaceAll("\\", "/");
  if (slashed === MOUNT) return "";
  if (slashed.startsWith(`${MOUNT}/`)) return slashed.slice(MOUNT.length + 1);
  return path.isAbsolute(file) ? path.relative(workspace, file).replaceAll("\\", "/") : slashed;
}
