/**
 * What a repository uses, read from its project files: a part (`dotnet`, `aspnetcore`, `xunit`, `node`, `typescript`,
 * `angular`, `vitest`, `python`) and its major version, undefined when the version is not known.
 */
export interface RepositoryStack {
  components: ReadonlyMap<string, string | undefined>;
}
