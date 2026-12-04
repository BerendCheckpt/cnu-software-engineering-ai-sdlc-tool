/**
 * The life of one proof version (ADR 0015): a `draft` waits for a person; `approved` is the one in use for its id;
 * `superseded` was approved until a newer version was; `deprecated` retires the id.
 */
export const PROOF_STATES = ["draft", "approved", "superseded", "deprecated"] as const;
