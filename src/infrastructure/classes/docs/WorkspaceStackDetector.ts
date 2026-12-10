import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RepositoryStack } from "../../../domain/interfaces/docs/RepositoryStack.js";
import type { IStackDetector } from "../../../ports/interfaces/docs/IStackDetector.js";
import { errorMessage } from "../../../shared/helpers/errors/errorMessage.js";
import { detectLanguages } from "../../../shared/helpers/workspace/detectLanguages.js";
import { dotnetMajorVersion } from "../../../shared/helpers/workspace/dotnetMajorVersion.js";
import { findDotnetProjects } from "../../../shared/helpers/workspace/findDotnetProjects.js";

/** How deep .NET projects are looked for, as for the container runner. */
const PROJECT_DEPTH = 3;

const ASPNETCORE = /Sdk="Microsoft\.NET\.Sdk\.Web"|Include="Microsoft\.AspNetCore\./i;

const XUNIT = /<PackageReference\s+Include="xunit/i;

const MAJOR = /\d+/;

type Components = Map<string, string | undefined>;

/**
 * What a repository uses, for picking its documentation (ADR 0017): `package.json` at the top (Node, TypeScript,
 * Angular's major version, Vitest), `.csproj` files up to three folders down (.NET's major version, ASP.NET Core,
 * xUnit) and the Python project files.
 */
export class WorkspaceStackDetector implements IStackDetector {
  constructor(private readonly warn: (message: string) => void = () => undefined) {}

  detect(workspace: string): RepositoryStack {
    const components: Components = new Map();
    this.attempt("package.json", () => { this.node(workspace, components); });
    this.attempt(".NET projects", () => { this.dotnet(workspace, components); });
    if (detectLanguages(workspace).includes("python")) components.set("python", undefined);
    return { components };
  }

  private node(workspace: string, components: Components): void {
    const file = path.join(workspace, "package.json");
    if (!existsSync(file)) return;
    const pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const dependencies = new Map<string, string>();
    for (const key of ["dependencies", "devDependencies", "peerDependencies"]) {
      const group = pkg[key];
      if (group && typeof group === "object") {
        for (const [name, version] of Object.entries(group)) dependencies.set(name.toLowerCase(), String(version));
      }
    }
    components.set("node", undefined);
    if (dependencies.has("typescript") || existsSync(path.join(workspace, "tsconfig.json"))) components.set("typescript", undefined);
    const angular = dependencies.get("@angular/core");
    if (angular !== undefined) components.set("angular", MAJOR.exec(angular)?.[0]);
    if (dependencies.has("vitest")) components.set("vitest", undefined);
  }

  private dotnet(workspace: string, components: Components): void {
    for (const project of findDotnetProjects(workspace, PROJECT_DEPTH)) {
      const text = readFileSync(project, "utf8");
      const major = dotnetMajorVersion(text);
      if (!components.has("dotnet") || (components.get("dotnet") === undefined && major !== undefined)) {
        components.set("dotnet", major === undefined ? undefined : String(major));
      }
      if (ASPNETCORE.test(text)) components.set("aspnetcore", undefined);
      if (XUNIT.test(text)) components.set("xunit", undefined);
    }
  }

  /** A broken project file costs only its own part of the stack. */
  private attempt(what: string, read: () => void): void {
    try {
      read();
    } catch (error) {
      this.warn(`Could not read ${what}: ${errorMessage(error)}`);
    }
  }
}
