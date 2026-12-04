import { LANGUAGES } from "../../../shared/constants/workspace/LANGUAGES.js";

/** A proof is for one language aisdlc knows, or for `any`, such as a process rule. */
export const PROOF_LANGUAGES = [...LANGUAGES, "any"] as const;
