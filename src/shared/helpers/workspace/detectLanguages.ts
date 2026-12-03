import { existsSync } from "node:fs";
import path from "node:path";
import type { Language } from "../../types/workspace/Language.js";
import { hasDotnetProject } from "./hasDotnetProject.js";

const PYTHON_PROJECT_FILES = ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt"];

/** The languages a repository holds, from the project files in its top folder. */
export function detectLanguages(workspace: string): Language[] {
  const found: Language[] = [];
  if (hasDotnetProject(workspace)) found.push("dotnet");
  if (existsSync(path.join(workspace, "package.json"))) found.push("typescript");
  if (PYTHON_PROJECT_FILES.some((f) => existsSync(path.join(workspace, f)))) found.push("python");
  return found;
}
