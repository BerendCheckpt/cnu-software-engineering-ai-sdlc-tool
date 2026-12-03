import { execFile } from "node:child_process";
import type { IProcessRunner } from "../../../ports/interfaces/process/IProcessRunner.js";
import type { ProcessResult } from "../../../ports/interfaces/process/ProcessResult.js";

const DEFAULT_TIMEOUT_MS = 10 * 60_000;

/**
 * Runs a program with `execFile` and `shell: false`: arguments reach the program as given, never via a shell.
 * `env` replaces the inherited environment, so a secret can reach a program by name without being in its arguments.
 */
export class ExecFileRunner implements IProcessRunner {
  run(command: string, args: string[], cwd: string, timeoutMs = DEFAULT_TIMEOUT_MS, env = process.env): Promise<ProcessResult> {
    return new Promise((resolve) => {
      execFile(command, args, { cwd, env, shell: false, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
          resolve({ exitCode: code, stdout, stderr: stderr || (error?.message ?? "") });
        });
    });
  }
}
