import { readFileSync } from "node:fs";
import { z } from "zod";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import { programName } from "../../../shared/helpers/process/programName.js";
import { dotnetMajorVersion } from "../../../shared/helpers/workspace/dotnetMajorVersion.js";
import { findDotnetProjects } from "../../../shared/helpers/workspace/findDotnetProjects.js";
import { RUNNER_NAME } from "../../constants/process/RUNNER_NAME.js";
import { RunnerSchema } from "../../constants/process/RunnerSchema.js";
import { loadYaml } from "../../helpers/config/loadYaml.js";
import type { RunnerSpec } from "../../types/process/RunnerSpec.js";

const Catalog = z.object({
  runners: z.record(z.string().regex(RUNNER_NAME), RunnerSchema),
  commands: z.record(z.string().regex(RUNNER_NAME), z.string().regex(RUNNER_NAME)),
});

/** The runners in `config/runners.yaml`, and which one a program runs in. */
export class RunnerCatalog {
  private readonly catalog: z.infer<typeof Catalog>;

  constructor(file: string) {
    this.catalog = loadYaml(file, Catalog);
  }

  /** The runner for `command` (a program name or path) in this workspace. */
  runnerFor(command: string, workspace: string): RunnerSpec {
    const program = programName(command).toLowerCase();
    const name = program === "dotnet" ? `dotnet${String(this.dotnetMajor(workspace))}` : this.catalog.commands[program];
    const runner = name ? this.catalog.runners[name] : undefined;
    if (!runner) throw new DomainError(`No container runner for ${program}${name ? ` (${name})` : ""} in runners.yaml.`);
    return runner;
  }

  /** The .NET major version of the first project found, from `<TargetFramework>net10.0</TargetFramework>`. */
  private dotnetMajor(workspace: string): number {
    for (const project of findDotnetProjects(workspace, 3)) {
      const major = dotnetMajorVersion(readFileSync(project, "utf8"));
      if (major !== undefined) return major;
    }
    throw new DomainError("No <TargetFramework> found, so the .NET SDK version is unknown.");
  }
}
