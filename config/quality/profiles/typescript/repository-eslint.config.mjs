// The repository's ESLint config: the aisdlc profile, plus any stricter rules this repository wants after it.
// aisdlc's quality check also lints with the profile on its own, so switching a rule off here has no effect.
import aisdlc from "./eslint.config.aisdlc.mjs";

export default [...aisdlc];
