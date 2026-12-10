/** The .NET major version of a project file, from `<TargetFramework>net10.0</TargetFramework>` (or the first of `<TargetFrameworks>`). */
export function dotnetMajorVersion(project: string): number | undefined {
  const framework = /<TargetFrameworks?>\s*net(\d+)\.\d/.exec(project);
  return framework ? Number(framework[1]) : undefined;
}
