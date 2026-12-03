import path from "node:path";
import { MarkdownChunker } from "../../../domain/classes/docs/MarkdownChunker.js";
import { CodeTermExtractor } from "../../../domain/classes/knowledge/CodeTermExtractor.js";
import { QuestionIndex } from "../../../domain/classes/migration/QuestionIndex.js";
import { PathGuard } from "../../../domain/classes/security/PathGuard.js";
import { NO_NOISE_RULES } from "../../../domain/constants/migration/NO_NOISE_RULES.js";
import type { DocChunk } from "../../../domain/interfaces/docs/DocChunk.js";
import type { MigrationPath } from "../../../domain/interfaces/migration/MigrationPath.js";
import type { MigrationStep } from "../../../domain/interfaces/migration/MigrationStep.js";
import type { NoiseRules } from "../../../domain/interfaces/migration/NoiseRules.js";
import type { OpenQuestion } from "../../../domain/interfaces/migration/OpenQuestion.js";
import type { MigrationOutcome } from "../../../domain/types/migration/MigrationOutcome.js";
import type { IDocStore } from "../../../ports/interfaces/docs/IDocStore.js";
import type { IMigrationCatalog } from "../../../ports/interfaces/migration/IMigrationCatalog.js";
import type { IRepoMirror } from "../../../ports/interfaces/repository/IRepoMirror.js";
import { QUALITY_DONE } from "../../../shared/constants/quality/QUALITY_DONE.js";
import { writeTextFile } from "../../../shared/helpers/workspace/writeTextFile.js";
import type { MigrationRequest } from "../../interfaces/migration/MigrationRequest.js";
import type { RequestDocs } from "../docs/RequestDocs.js";

const LOCATIONS_PER_STEP = 5;

const COMMON_SHARE = 0.25;

const MIN_COMMON_SECTIONS = 4;

/** A line that starts with a link, such as a row of a breaking-change table: `[Title](relative/page)`. */
const LINKED_ITEM = /^\[([^\]\n]+)\]\(([^)\s]+)\)/gm;

interface Candidate {
  heading: string;
  docUrl: string;
  text: string;
  /** How many different terms a file must contain to count. */
  minTerms: number;
}

/** Whether the repository uses a doc area, from the markers in `config/noise.yaml`; asked once per area. */
class AreaGate {
  private readonly answers = new Map<string, Promise<boolean>>();
  private readonly markers: Map<string, string[]>;

  constructor(areas: Record<string, string[]>, private readonly check: (markers: string[]) => Promise<boolean>) {
    this.markers = new Map(Object.entries(areas).map(([area, markers]) => [area.toLowerCase(), markers]));
  }

  uses(area: string): Promise<boolean> {
    const key = area.toLowerCase();
    const markers = this.markers.get(key);
    // An area without markers is not gated.
    if (!markers) return Promise.resolve(true);
    let answer = this.answers.get(key);
    if (!answer) {
      answer = this.check(markers);
      this.answers.set(key, answer);
    }
    return answer;
  }
}

/**
 * Makes the initial migration plan, without a model, and stops at the first missing precondition:
 * a crystallized skill wins; a delegated path goes to its agent; an unknown path or missing official docs go back to a human;
 * an unmirrored repository needs its URL from a human.
 */
export class PlanMigration {
  private readonly work: PathGuard;

  constructor(
    workRoot: string,
    private readonly catalog: IMigrationCatalog,
    private readonly docs: IDocStore,
    private readonly requestDocs: RequestDocs,
    private readonly mirror: IRepoMirror,
    private readonly rules: NoiseRules = NO_NOISE_RULES,
    private readonly extractor = new CodeTermExtractor(rules.commonTerms),
  ) {
    this.work = new PathGuard(workRoot);
  }

  async execute(request: MigrationRequest): Promise<MigrationOutcome> {
    const { from, to, repository } = request;
    const skill = this.catalog.findSkill(from, to);
    if (skill) return { kind: "skill", skill };

    const migration = this.catalog.findPath(from, to);
    if (!migration) {
      return { kind: "escalate", reason: `No migration from ${from} to ${to} is grounded in official documentation.` };
    }
    // An agent does this migration itself (it clones what it needs), so docs and the mirror are not checked.
    if (migration.agent) return { kind: "delegate", agent: migration.agent, path: migration };

    const missing: string[] = [];
    for (const id of [...migration.sourceDocs, ...migration.targetDocs]) {
      if (!(await this.docs.hasSource(id))) missing.push(id);
    }
    if (missing.length) return this.requestMissingDocs(migration, missing);

    if (!(await this.mirror.exists(repository))) return { kind: "repo-missing", repository };

    const { steps, tooCommon } = await this.locateSteps(migration, repository);
    const questions: OpenQuestion[] = steps.filter((s) => s.decision === "question")
      .map((s, i) => ({ id: `Q${String(i + 1)}`, status: "needs-attention", topic: s.note ?? s.heading }));
    const reportPath = this.writePlan(migration, repository, steps, questions, tooCommon);
    return { kind: "plan", path: migration, steps, questions, reportPath };
  }

  private async requestMissingDocs(migration: MigrationPath, missing: string[]): Promise<MigrationOutcome> {
    const reason = `Migration ${migration.from} -> ${migration.to} needs it.`;
    const approvalIds: string[] = [];
    for (const id of missing) {
      const result = await this.requestDocs.execute(id, reason);
      // Not in the manifest means no official page is known: do not migrate.
      if (result.kind === "unknown") return { kind: "escalate", reason: `No official documentation source for ${id}.` };
      if (result.kind === "requested") approvalIds.push(result.approval.id);
    }
    return { kind: "docs-missing", missing, approvalIds };
  }

  /**
   * One step per section of the target docs, and per linked item in a section, with a decision:
   * - `port`: it names an API the repository uses. A location belongs to the first step that finds it, so later
   *   sections that only repeat it add no step.
   * - `drop`: one step per doc area the repository does not use, so a reader sees what was left out and why.
   * - `question`: it names only terms found in so many sections that they cannot tell a change apart, and the
   *   repository uses one of them. A human decides whether it applies.
   * Left out: sections that repeat an earlier one word for word, and sections whose APIs the repository does not use.
   */
  private async locateSteps(migration: MigrationPath, repository: string) {
    const chunks: DocChunk[] = [];
    for (const id of migration.targetDocs) chunks.push(...await this.docs.chunksOf(id));
    const tooCommon = this.tooCommon(chunks);
    const areas = new AreaGate(this.rules.areas, (markers) => this.mirror.uses(repository, markers));
    const seenSections = new Set<string>();
    const droppedAreas = new Set<string>();
    const listed = new Set<string>();
    const steps: MigrationStep[] = [];
    for (const chunk of chunks) {
      const text = chunk.content.toLowerCase().replace(/\s+/g, " ");
      if (seenSections.has(text)) continue;
      seenSections.add(text);
      const area = MarkdownChunker.areaOf(chunk.heading);
      if (!(await areas.uses(area))) {
        if (!droppedAreas.has(area.toLowerCase())) {
          droppedAreas.add(area.toLowerCase());
          steps.push({ heading: area, docUrl: chunk.url, locations: [], decision: "drop",
            note: `The repository does not use ${area}.` });
        }
        continue;
      }

      for (const candidate of this.candidates(chunk)) {
        const terms = this.extractor.extract(candidate.text, tooCommon);
        if (!terms.length) {
          const question = await this.questionFor(candidate, tooCommon, repository);
          if (question) steps.push(question);
          continue;
        }
        const found = await this.mirror.search(repository, terms, LOCATIONS_PER_STEP + listed.size, candidate.minTerms);
        const locations = found.filter((l) => !listed.has(`${l.path}:${String(l.line)}`)).slice(0, LOCATIONS_PER_STEP);
        locations.forEach((l) => listed.add(`${l.path}:${String(l.line)}`));
        if (locations.length) steps.push({ heading: candidate.heading, docUrl: candidate.docUrl, locations, decision: "port" });
      }
    }
    return { steps, tooCommon: [...tooCommon].sort((a, b) => a.localeCompare(b)) };
  }

  /** A `question` step when a candidate names only too-common terms and the repository uses one of them. */
  private async questionFor(candidate: Candidate, tooCommon: Set<string>, repository: string): Promise<MigrationStep | undefined> {
    const common = this.extractor.extract(candidate.text).filter((t) => tooCommon.has(t.toLowerCase()));
    if (!common.length) return undefined;
    const found = await this.mirror.search(repository, common, 1);
    if (!found.length) return undefined;
    return {
      heading: candidate.heading,
      docUrl: candidate.docUrl,
      locations: [],
      decision: "question",
      note: `${candidate.heading}: names only ${common.join(", ")}, which the repository uses but too many sections ` +
        "name to tell this change apart. Check the section by hand and decide whether it applies.",
    };
  }

  /**
   * A section's own text, and each linked item in it, such as a row of a breaking-change table. An item's terms
   * belong together (`BackgroundService` and its `ExecuteAsync`), so a file must contain two of them to count.
   */
  private candidates(chunk: DocChunk): Candidate[] {
    // Both groups of LINKED_ITEM are required, so a match always has them.
    const items = [...chunk.content.matchAll(LINKED_ITEM)].map(([, title = "", href = ""]) => ({
      heading: `${chunk.heading} › ${title}`,
      docUrl: new URL(href, chunk.url).href,
      text: title,
      minTerms: 2,
    }));
    const rest = chunk.content.replace(LINKED_ITEM, "");
    return [{ heading: chunk.heading, docUrl: chunk.url, text: `${chunk.heading}\n${rest}`, minTerms: 1 }, ...items];
  }

  /** Lower-case terms named in at least a quarter of the sections (and at least 4): wording, not an API. */
  private tooCommon(chunks: DocChunk[]): Set<string> {
    const threshold = Math.max(MIN_COMMON_SECTIONS, Math.ceil(chunks.length * COMMON_SHARE));
    const sections = new Map<string, number>();
    for (const chunk of chunks) {
      for (const term of new Set(this.extractor.all(`${chunk.heading}\n${chunk.content}`).map((t) => t.toLowerCase()))) {
        sections.set(term, (sections.get(term) ?? 0) + 1);
      }
    }
    return new Set([...sections].filter(([, count]) => count >= threshold).map(([term]) => term));
  }

  private writePlan(
    migration: MigrationPath, repository: string, steps: MigrationStep[], questions: OpenQuestion[], tooCommon: string[],
  ): string {
    const file = this.work.resolve(path.join("migrations", `${migration.from}-to-${migration.to}-${repository}.md`));
    const ported = steps.filter((s) => s.decision === "port");
    const questionOf = new Map(steps.filter((s) => s.decision === "question").map((s, i) => [s, questions[i]?.id]));
    const lines = [
      `# Migration plan: ${migration.from} to ${migration.to} for ${repository}`,
      "",
      "Initial plan, generated from the official documentation and a read-only search of the repository.",
      "A human reviews it before any change is made.",
      "",
      ...(migration.tool ? ["## Start with", "", migration.tool, ""] : []),
      ...(questions.length ? [
        "## Open questions",
        "",
        "The index below is authoritative for status. Answer each question before the migration starts.",
        "",
        ...QuestionIndex.render(questions),
        "",
      ] : []),
      ...(steps.length ? [
        "## Steps",
        "",
        "| Decision | Step | Locations |",
        "|---|---|---|",
        ...steps.map((s) => `| ${s.decision} | ${s.heading.replaceAll("|", "\\|")} | ` +
          `${String(s.decision === "port" ? s.locations.length : s.decision === "question" ? questionOf.get(s) : s.note)} |`),
        "",
      ] : []),
      "## Affected code",
      "",
      ...(ported.length ? ported.flatMap((s) => [
        `### ${s.heading}`,
        "",
        `Source: ${s.docUrl}`,
        "",
        ...s.locations.map((l) => `- \`${l.path}:${String(l.line)}\` ${l.text}`),
        "",
      ]) : ["No code in the repository matches an API named in the breaking-change documentation.", ""]),
      ...(tooCommon.length ? [
        "## Ignored as too common",
        "",
        "Named in so many sections of these docs that they are wording, not an API. Add them to config/noise.yaml",
        "under commonTerms to leave them out of every plan.",
        "",
        ...tooCommon.map((t) => `- ${t}`),
        "",
      ] : []),
      "## Documentation used",
      "",
      ...[...migration.sourceDocs, ...migration.targetDocs].map((id) => `- ${id}`),
      "",
      "## Done when",
      "",
      ...QUALITY_DONE,
      "",
    ];
    writeTextFile(file, lines.join("\n"));
    return file;
  }
}
