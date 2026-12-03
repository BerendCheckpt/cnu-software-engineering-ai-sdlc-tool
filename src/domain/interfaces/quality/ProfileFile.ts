/** One file of a linter profile: where it goes, and what it holds. */
export interface ProfileFile {
  /** A forward-slash path: inside the profile folder for `check`, inside the repository for `apply`. */
  path: string;
  content: string;
}
