import type { ShellContext } from "./ShellContext.js";

/** Output plus what a session should remember; a one-off command only prints the text. */
export interface CommandResult {
  text: string;
  remember?: ShellContext;
  /** The process exit code of a one-off command; 0 when left out. A failed quality gate is 1. */
  exitCode?: number;
}
