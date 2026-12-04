import { proofDigest } from "../../helpers/proof/proofDigest.js";
import type { ProofContent } from "../../interfaces/proof/ProofContent.js";
import type { ProofProps } from "../../interfaces/proof/ProofProps.js";
import type { ProofKind } from "../../types/proof/ProofKind.js";
import type { ProofLanguage } from "../../types/proof/ProofLanguage.js";
import type { ProofState } from "../../types/proof/ProofState.js";
import { DomainError } from "../errors/DomainError.js";

const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const TAG = /^[a-z0-9][a-z0-9.#+-]{0,31}$/;
const MAX_TAGS = 12;
const MAX_TITLE = 120;
const MAX_BODY = 64 * 1024;

/**
 * One version of a piece of good practice (ADR 0015): a snippet, a template or steps that a person approved, so a
 * small model copies it instead of inventing. A version's content never changes; a change is a new draft version,
 * and the approved version stays in use until a person approves the new one.
 */
export class Proof {
  private constructor(private props: ProofProps) {}

  /** A new draft. Line endings become LF, so the digest is the same on every checkout. */
  static draft(content: ProofContent, version: number): Proof {
    if (!Number.isInteger(version) || version < 1) throw new DomainError(`Not a proof version: ${String(version)}.`);
    const clean = Proof.validated(content);
    return new Proof({ ...clean, version, digest: proofDigest(clean), state: "draft", createdAt: new Date().toISOString() });
  }

  static restore(props: ProofProps): Proof {
    return new Proof({ ...props, tags: [...props.tags] });
  }

  get id(): string { return this.props.id; }
  get version(): number { return this.props.version; }
  get kind(): ProofKind { return this.props.kind; }
  get language(): ProofLanguage { return this.props.language; }
  get title(): string { return this.props.title; }
  get tags(): readonly string[] { return this.props.tags; }
  get always(): boolean { return this.props.always; }
  get body(): string { return this.props.body; }
  get digest(): string { return this.props.digest; }
  get state(): ProofState { return this.props.state; }

  approve(decidedBy: string): void {
    if (this.props.state !== "draft") throw new DomainError(`Proof ${this.label} is ${this.props.state}, not a draft.`);
    this.decide("approved", decidedBy);
  }

  /** The approved version steps aside for a newer approved one. */
  supersede(): void {
    if (this.props.state !== "approved") throw new DomainError(`Proof ${this.label} is ${this.props.state}, not approved.`);
    this.props.state = "superseded";
  }

  /** Retires the version in use or waiting; superseded versions stay as history. */
  deprecate(reason: string, decidedBy: string): void {
    if (this.props.state !== "approved" && this.props.state !== "draft") {
      throw new DomainError(`Proof ${this.label} is ${this.props.state}; only an approved or draft one can be deprecated.`);
    }
    if (reason.trim().length < 3) throw new DomainError("Deprecating a proof needs a reason.");
    this.decide("deprecated", decidedBy);
    this.props.reason = reason.trim();
  }

  toProps(): ProofProps {
    return { ...this.props, tags: [...this.props.tags] };
  }

  private get label(): string {
    return `${this.props.id} v${String(this.props.version)}`;
  }

  private decide(state: ProofState, decidedBy: string): void {
    if (!decidedBy.trim()) throw new DomainError("A decision needs the name of the person who made it.");
    this.props.state = state;
    this.props.decidedBy = decidedBy;
    this.props.decidedAt = new Date().toISOString();
  }

  private static validated(content: ProofContent): ProofContent {
    if (!ID.test(content.id)) {
      throw new DomainError(`Not a proof id: ${content.id}. Use 1-64 lowercase letters, digits and dashes.`);
    }
    const title = content.title.trim();
    if (title.length < 3 || title.length > MAX_TITLE) throw new DomainError(`Proof ${content.id} needs a title of 3-${String(MAX_TITLE)} characters.`);
    const tags = [...new Set(content.tags.map((t) => t.trim().toLowerCase()))].sort((a, b) => a.localeCompare(b));
    const badTag = tags.find((t) => !TAG.test(t));
    if (badTag !== undefined) throw new DomainError(`Proof ${content.id} has a tag that is not one word: ${badTag}.`);
    if (tags.length > MAX_TAGS) throw new DomainError(`Proof ${content.id} has more than ${String(MAX_TAGS)} tags.`);
    const body = content.body.replaceAll("\r\n", "\n").trim();
    if (!body) throw new DomainError(`Proof ${content.id} has no body.`);
    if (body.length > MAX_BODY) throw new DomainError(`Proof ${content.id} is longer than ${String(MAX_BODY)} characters.`);
    return {
      id: content.id, kind: content.kind, language: content.language, title, tags, always: content.always, body,
      ...(content.sourceSolutionId ? { sourceSolutionId: content.sourceSolutionId } : {}),
    };
  }
}
