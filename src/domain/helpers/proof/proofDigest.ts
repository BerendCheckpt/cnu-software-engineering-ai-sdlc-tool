import { createHash } from "node:crypto";
import type { ProofContent } from "../../interfaces/proof/ProofContent.js";

/** sha256 over every reviewed field, so changing a tag or the title is a change as much as the body. */
export function proofDigest(content: ProofContent): string {
  const fields = [content.id, content.kind, content.language, content.title, content.tags, content.always, content.body,
    content.sourceSolutionId ?? null];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}
