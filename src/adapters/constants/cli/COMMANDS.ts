import type { CliCommand } from "../../interfaces/cli/CliCommand.js";
import { APPROVAL_COMMANDS } from "./APPROVAL_COMMANDS.js";
import { CLEANUP_COMMANDS } from "./CLEANUP_COMMANDS.js";
import { DB_COMMANDS } from "./DB_COMMANDS.js";
import { DOCS_COMMANDS } from "./DOCS_COMMANDS.js";
import { MIGRATION_COMMANDS } from "./MIGRATION_COMMANDS.js";
import { PROOF_COMMANDS } from "./PROOF_COMMANDS.js";
import { QUALITY_COMMANDS } from "./QUALITY_COMMANDS.js";
import { REPO_COMMANDS } from "./REPO_COMMANDS.js";
import { SOLUTION_COMMANDS } from "./SOLUTION_COMMANDS.js";
import { SYNC_DOCUMENTATION_COMMANDS } from "./SYNC_DOCUMENTATION_COMMANDS.js";

/** Every CLI command, in the order `usage` lists them. */
export const COMMANDS: CliCommand[] = [
  ...SOLUTION_COMMANDS,
  ...APPROVAL_COMMANDS,
  ...DOCS_COMMANDS,
  ...SYNC_DOCUMENTATION_COMMANDS,
  ...REPO_COMMANDS,
  ...CLEANUP_COMMANDS,
  ...MIGRATION_COMMANDS,
  ...QUALITY_COMMANDS,
  ...PROOF_COMMANDS,
  ...DB_COMMANDS,
];
