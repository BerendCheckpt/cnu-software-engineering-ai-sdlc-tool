import type { App } from "../../types/composition/App.js";
import type { Ask } from "../../types/cli/Ask.js";
import type { CommandResult } from "./CommandResult.js";
import type { ParsedArgs } from "./ParsedArgs.js";

export interface CliCommand {
  readonly name: string;
  readonly usage: string;
  /** `ask` is there only when a person sits at an interactive terminal; a model's call never has it. */
  run(app: App, args: ParsedArgs, ask?: Ask): Promise<string | CommandResult> | string | CommandResult;
}
