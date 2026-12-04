import type { Proof } from "../../../domain/classes/proof/Proof.js";
import { hash } from "../migration/hash.js";

/** `<id>:v<version>,…@<hash>`: names each draft and fingerprints their digests, so a changed draft needs a new approval. */
export function proofTarget(drafts: readonly Proof[]): string {
  const sorted = [...drafts].sort((a, b) => a.id.localeCompare(b.id));
  return `${sorted.map((d) => `${d.id}:v${String(d.version)}`).join(",")}@${hash(sorted.map((d) => d.digest).join("\n"))}`;
}
