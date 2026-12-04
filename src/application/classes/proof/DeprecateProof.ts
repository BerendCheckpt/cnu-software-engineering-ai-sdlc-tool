import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { Proof } from "../../../domain/classes/proof/Proof.js";
import type { IProofStore } from "../../../ports/interfaces/proof/IProofStore.js";

/** Retires a proof id: its approved version and any waiting draft. Only a person decides this. */
export class DeprecateProof {
  constructor(private readonly proofs: IProofStore) {}

  async execute(id: string, reason: string, decidedBy: string): Promise<Proof[]> {
    const live = (await this.proofs.versions(id)).filter((v) => v.state === "approved" || v.state === "draft");
    if (!live.length) throw new DomainError(`No approved or draft proof ${id}.`);
    for (const proof of live) proof.deprecate(reason, decidedBy);
    await this.proofs.saveAll(live);
    return live;
  }
}
