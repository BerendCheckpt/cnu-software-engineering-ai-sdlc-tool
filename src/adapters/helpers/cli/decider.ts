import { userInfo } from "node:os";
import type { ParsedArgs } from "../../interfaces/cli/ParsedArgs.js";

/** Whoever runs the CLI is the human who decides, unless `--by` names them. */
export function decider(args: ParsedArgs): string {
  return args.options.by ?? userInfo().username;
}
