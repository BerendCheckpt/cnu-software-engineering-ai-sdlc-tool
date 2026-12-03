/** The local, git-ignored settings file (`.env`) that holds tokens and URLs. */
export interface ISettingsFile {
  /** Sets `name=value`, replacing an existing line for `name`. */
  set(name: string, value: string): void;
}
