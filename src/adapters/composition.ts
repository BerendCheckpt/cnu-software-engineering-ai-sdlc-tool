import path from "node:path";
import { fileURLToPath } from "node:url";
import { DecideApproval } from "../application/classes/approval/DecideApproval.js";
import { MigrateKnowledgeStore } from "../application/classes/database/MigrateKnowledgeStore.js";
import { StartDatabase } from "../application/classes/database/StartDatabase.js";
import { RequestApproval } from "../application/classes/approval/RequestApproval.js";
import { AnalyzeRepository } from "../application/classes/cleanup/AnalyzeRepository.js";
import { CheckBatch } from "../application/classes/cleanup/CheckBatch.js";
import { CheckCi } from "../application/classes/cleanup/CheckCi.js";
import { CleanupFolders } from "../application/classes/cleanup/CleanupFolders.js";
import { CleanupStatus } from "../application/classes/cleanup/CleanupStatus.js";
import { EscalateBatch } from "../application/classes/cleanup/EscalateBatch.js";
import { FinishCleanup } from "../application/classes/cleanup/FinishCleanup.js";
import { MeasureWorkspace } from "../application/classes/cleanup/MeasureWorkspace.js";
import { NextBatch } from "../application/classes/cleanup/NextBatch.js";
import { RetryBatch } from "../application/classes/cleanup/RetryBatch.js";
import { SkipBatch } from "../application/classes/cleanup/SkipBatch.js";
import { FindDocReference } from "../application/classes/docs/FindDocReference.js";
import { PullDocs } from "../application/classes/docs/PullDocs.js";
import { ReindexDocs } from "../application/classes/docs/ReindexDocs.js";
import { RequestDocs } from "../application/classes/docs/RequestDocs.js";
import { SearchDocs } from "../application/classes/docs/SearchDocs.js";
import { SyncDocumentation } from "../application/classes/docs/SyncDocumentation.js";
import { EvaluateSolution } from "../application/classes/evaluation/EvaluateSolution.js";
import { PrepareWorkspace } from "../application/classes/evaluation/PrepareWorkspace.js";
import { ReopenSolution } from "../application/classes/evaluation/ReopenSolution.js";
import { ReviseSolution } from "../application/classes/evaluation/ReviseSolution.js";
import { RunEvaluations } from "../application/classes/evaluation/RunEvaluations.js";
import { WriteReport } from "../application/classes/evaluation/WriteReport.js";
import { CrystallizeFolders } from "../application/classes/migration/CrystallizeFolders.js";
import { CrystallizeMigration } from "../application/classes/migration/CrystallizeMigration.js";
import { PlanMigration } from "../application/classes/migration/PlanMigration.js";
import { CheckPlan } from "../application/classes/plan/CheckPlan.js";
import { FindProofs } from "../application/classes/proof/FindProofs.js";
import { ApproveProofs } from "../application/classes/proof/ApproveProofs.js";
import { CrystallizeProof } from "../application/classes/proof/CrystallizeProof.js";
import { DeprecateProof } from "../application/classes/proof/DeprecateProof.js";
import { ImportProofs } from "../application/classes/proof/ImportProofs.js";
import { ProofProposer } from "../application/classes/proof/ProofProposer.js";
import { RequestCrystallization } from "../application/classes/migration/RequestCrystallization.js";
import { ApplyProfiles } from "../application/classes/quality/ApplyProfiles.js";
import { RunQualityCheck } from "../application/classes/quality/RunQualityCheck.js";
import { SonarFixLoop } from "../application/classes/quality/SonarFixLoop.js";
import { BrowseCode } from "../application/classes/repository/BrowseCode.js";
import { LinkRepository } from "../application/classes/repository/LinkRepository.js";
import { MirrorRepository } from "../application/classes/repository/MirrorRepository.js";
import { RequestClone } from "../application/classes/repository/RequestClone.js";
import { AcceptSolution } from "../application/classes/solution/AcceptSolution.js";
import { AcceptSuggestion } from "../application/classes/solution/AcceptSuggestion.js";
import { LookupSolutions } from "../application/classes/solution/LookupSolutions.js";
import { ProposeSolution } from "../application/classes/solution/ProposeSolution.js";
import { RecordApplication } from "../application/classes/solution/RecordApplication.js";
import { RejectSuggestion } from "../application/classes/solution/RejectSuggestion.js";
import { CleanupPlanner } from "../domain/classes/cleanup/CleanupPlanner.js";
import { DiffClassifier } from "../domain/classes/cleanup/DiffClassifier.js";
import { DocScopeResolver } from "../domain/classes/docs/DocScopeResolver.js";
import { MarkdownChunker } from "../domain/classes/docs/MarkdownChunker.js";
import { DomainError } from "../domain/classes/errors/DomainError.js";
import { QualityGate } from "../domain/classes/quality/QualityGate.js";
import { UrlPolicy } from "../domain/classes/security/UrlPolicy.js";
import { ContainerGateFactory } from "../infrastructure/classes/cleanup/ContainerGateFactory.js";
import { DependencyRestorer } from "../infrastructure/classes/cleanup/DependencyRestorer.js";
import { FileDocArchive } from "../infrastructure/classes/docs/FileDocArchive.js";
import { HttpDocFetcher } from "../infrastructure/classes/docs/HttpDocFetcher.js";
import { WorkspaceStackDetector } from "../infrastructure/classes/docs/WorkspaceStackDetector.js";
import { YamlSourceCatalog } from "../infrastructure/classes/docs/YamlSourceCatalog.js";
import { SonarClient } from "../infrastructure/classes/evaluation/SonarClient.js";
import { DotnetFormatter } from "../infrastructure/classes/formatters/DotnetFormatter.js";
import { EslintFormatter } from "../infrastructure/classes/formatters/EslintFormatter.js";
import { GhCiChecks } from "../infrastructure/classes/git/GhCiChecks.js";
import { GhIssueTracker } from "../infrastructure/classes/git/GhIssueTracker.js";
import { GhPullRequestPublisher } from "../infrastructure/classes/git/GhPullRequestPublisher.js";
import { GitRepoMirror } from "../infrastructure/classes/git/GitRepoMirror.js";
import { GitWorkspace } from "../infrastructure/classes/git/GitWorkspace.js";
import { YamlMigrationCatalog } from "../infrastructure/classes/migration/YamlMigrationCatalog.js";
import { ContainerProcessRunner } from "../infrastructure/classes/process/ContainerProcessRunner.js";
import { ExecFileRunner } from "../infrastructure/classes/process/ExecFileRunner.js";
import { RunnerCatalog } from "../infrastructure/classes/process/RunnerCatalog.js";
import { ProgressHub } from "../infrastructure/classes/progress/ProgressHub.js";
import { ContainerQualityRunFactory } from "../infrastructure/classes/quality/ContainerQualityRunFactory.js";
import { FileProfileSource } from "../infrastructure/classes/quality/FileProfileSource.js";
import { GitWorkingTreeSnapshot } from "../infrastructure/classes/workspace/GitWorkingTreeSnapshot.js";
import type { IQualityRunFactory } from "../ports/interfaces/quality/IQualityRunFactory.js";
import { SessionLog } from "../infrastructure/classes/progress/SessionLog.js";
import { CleanupReportWriter } from "../infrastructure/classes/reporting/CleanupReportWriter.js";
import { EscalationReportWriter } from "../infrastructure/classes/reporting/EscalationReportWriter.js";
import { MarkdownReportWriter } from "../infrastructure/classes/reporting/MarkdownReportWriter.js";
import { MarkdownSkillWriter } from "../infrastructure/classes/reporting/MarkdownSkillWriter.js";
import { EnvFileSettings } from "../infrastructure/classes/config/EnvFileSettings.js";
import { DockerPostgresServer } from "../infrastructure/classes/postgres/DockerPostgresServer.js";
import { TextNormalizer } from "../domain/classes/knowledge/TextNormalizer.js";
import { PlanParser } from "../domain/classes/plan/PlanParser.js";
import { ProofMatcher } from "../domain/classes/proof/ProofMatcher.js";
import { PROOF_THRESHOLDS } from "../domain/constants/proof/PROOF_THRESHOLDS.js";
import { BrotliCodec } from "../infrastructure/classes/encoding/BrotliCodec.js";
import { MarkdownProofReader } from "../infrastructure/classes/proof/MarkdownProofReader.js";
import { PostgresProofStore } from "../infrastructure/classes/postgres/PostgresProofStore.js";
import { PostgresApprovalStore } from "../infrastructure/classes/postgres/PostgresApprovalStore.js";
import { PostgresCleanupStore } from "../infrastructure/classes/postgres/PostgresCleanupStore.js";
import { PostgresDatabase } from "../infrastructure/classes/postgres/PostgresDatabase.js";
import { PostgresDocStore } from "../infrastructure/classes/postgres/PostgresDocStore.js";
import { PostgresFixLoopStore } from "../infrastructure/classes/postgres/PostgresFixLoopStore.js";
import { PostgresLinkedRepositoryStore } from "../infrastructure/classes/postgres/PostgresLinkedRepositoryStore.js";
import { PostgresSolutionStore } from "../infrastructure/classes/postgres/PostgresSolutionStore.js";
import { SqliteKnowledgeCopier } from "../infrastructure/classes/postgres/SqliteKnowledgeCopier.js";
import { loadCleanupPolicy } from "../infrastructure/helpers/cleanup/loadCleanupPolicy.js";
import { loadEnvFile } from "../infrastructure/helpers/config/loadEnvFile.js";
import { loadNoiseRules } from "../infrastructure/helpers/migration/loadNoiseRules.js";
import { loadQualityPolicy } from "../infrastructure/helpers/quality/loadQualityPolicy.js";
import type { AppOptions } from "./interfaces/composition/AppOptions.js";
import type { AppPaths } from "./interfaces/composition/AppPaths.js";
import type { CleanupParts } from "./interfaces/composition/CleanupParts.js";

/** The repository root: `dist/adapters/composition.js` → `../..`. Override with `AISDLC_HOME`. */
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function appPaths(home = process.env.AISDLC_HOME ?? PACKAGE_ROOT): AppPaths {
  return {
    home,
    database: path.join(home, "knowledge", "knowledge.db"),
    docs: path.join(home, "knowledge", "docs"),
    mirrors: path.join(home, "mirrors"),
    work: path.join(home, "work"),
    sources: path.join(home, "config", "sources.yaml"),
    migrations: path.join(home, "config", "migrations.yaml"),
    migrationSkills: path.join(home, "skills", "migrations"),
    cleanupPolicy: path.join(home, "config", "cleanup.yaml"),
    noise: path.join(home, "config", "noise.yaml"),
    quality: path.join(home, "config", "quality.yaml"),
    profiles: path.join(home, "config", "quality", "profiles"),
    proofs: path.join(home, "knowledge", "proofs"),
    runners: path.join(home, "config", "runners.yaml"),
    history: path.join(home, "work", "shell-history.txt"),
    sessions: path.join(home, "work", "sessions"),
  };
}

/** The composition root: the only place that knows every concrete class. */
export function createApp(paths: AppPaths = appPaths(), options: AppOptions = {}) {
  // Tokens, URLs and ports come from `<home>/.env` (or the environment), before anything reads them.
  loadEnvFile(path.join(paths.home, ".env"));
  // PostgreSQL 19 (ADR 0016); it connects on first use, so `db up` works before the URL exists.
  const db = options.database ?? new PostgresDatabase(process.env.AISDLC_DATABASE_URL);
  const solutions = new PostgresSolutionStore(db);
  const approvals = new PostgresApprovalStore(db);
  const docs = new PostgresDocStore(db);
  const sources = new YamlSourceCatalog(paths.sources);
  const runner = new ExecFileRunner();
  const linkedRepositories = new PostgresLinkedRepositoryStore(db);
  // Mirrors aisdlc cloned, and folders the engineer already pulled and linked; both are only read.
  const mirror = new GitRepoMirror(paths.mirrors, runner, linkedRepositories);

  const lookup = new LookupSolutions(solutions);
  // Good-practice proofs (ADR 0015): bodies Brotli-encoded at rest, every version approved by a person.
  const proofs = new PostgresProofStore(db, new BrotliCodec());
  const normalizer = new TextNormalizer();
  const findProofs = new FindProofs(proofs, new ProofMatcher(normalizer, PROOF_THRESHOLDS), normalizer);
  const requestApproval = new RequestApproval(approvals);
  const requestDocs = new RequestDocs(sources, docs, requestApproval);
  const parts: CleanupParts = options.cleanup ?? containerParts(paths, runner);
  const fixLoops = new PostgresFixLoopStore(db);
  // One loop for every task that is scanned: a solution's eval and a clean-up batch's check (ADR 0010).
  const qualityPolicy = loadQualityPolicy(paths.quality);
  const profiles = new FileProfileSource(paths.profiles);
  const fixLoop = new SonarFixLoop(fixLoops, qualityPolicy, new EscalationReportWriter(),
    options.issueTracker ?? new GhIssueTracker(runner, paths.home), path.join(paths.work, "escalations"));
  const prepareWorkspace = new PrepareWorkspace(paths.work, solutions, mirror);
  // A solution is checked exactly like a clean-up batch: the same gates, in the same containers (ADR 0008).
  const { evaluators } = options;
  const runEvaluations = evaluators
    ? new RunEvaluations(paths.work, solutions, () => ({ evaluators, findingSources: [] }), ON_HOST,
      fixLoop, mirror, profiles)
    : new RunEvaluations(paths.work, solutions, (id) => parts.gates.forRun(id, "solution"), parts, fixLoop, mirror,
      profiles);
  const writeReport = new WriteReport(paths.work, solutions, new MarkdownReportWriter(), fixLoops);
  // Every step goes to the session's log; adapters attach the terminal as a second listener.
  const sessionLog = new SessionLog(paths.sessions);
  const progress = new ProgressHub();
  progress.attach(sessionLog);
  // Documentation is picked by language, framework and version (ADR 0017).
  const searchDocs = new SearchDocs(docs, new DocScopeResolver(sources.frameworks(), sources.all()));
  const findDocReference = new FindDocReference(docs, sources,
    new WorkspaceStackDetector((message) => { progress.emit("docs", "info", message); }));
  const cleanup = createCleanup(paths, db, mirror, runner, parts, fixLoop, progress, findDocReference, profiles);
  const migrations = new YamlMigrationCatalog(paths.migrations, paths.migrationSkills);
  const noise = loadNoiseRules(paths.noise);
  const archive = new FileDocArchive(paths.docs);
  const chunker = new MarkdownChunker(noise.boilerplateHeadings, sources.anchorStyles());
  const pullDocs = new PullDocs(sources, approvals, new HttpDocFetcher(new UrlPolicy(sources.docHosts())), archive, docs, chunker);
  const crystallizeFolders = new CrystallizeFolders(paths.work, paths.migrationSkills);
  const proofProposer = new ProofProposer(proofs, requestApproval);

  return {
    paths,
    sources,
    approvals,
    lookup,
    acceptSuggestion: new AcceptSuggestion(solutions),
    rejectSuggestion: new RejectSuggestion(solutions, lookup, findProofs),
    proposeSolution: new ProposeSolution(solutions),
    acceptSolution: new AcceptSolution(solutions),
    recordApplication: new RecordApplication(solutions),
    reviseSolution: new ReviseSolution(paths.work, solutions),
    reopenSolution: new ReopenSolution(solutions, fixLoop),
    plan: (name: string) => solutions.plan(name),
    requestApproval,
    decideApproval: new DecideApproval(approvals),
    requestDocs,
    pullDocs,
    reindexDocs: new ReindexDocs(sources, archive, docs, chunker),
    syncDocumentation: new SyncDocumentation(sources, docs, archive, requestApproval, pullDocs, chunker),
    searchDocs,
    hasDocs: (id: string) => docs.hasSource(id),
    requestClone: new RequestClone(sources, requestApproval),
    mirrorRepository: new MirrorRepository(sources, approvals, mirror),
    linkRepository: new LinkRepository(linkedRepositories, mirror),
    browseCode: new BrowseCode(mirror),
    evaluateSolution: new EvaluateSolution(paths.work, prepareWorkspace, runEvaluations, writeReport),
    writeReport,
    planMigration: new PlanMigration(paths.work, migrations, docs, requestDocs, mirror, noise),
    requestCrystallization: new RequestCrystallization(crystallizeFolders, solutions, migrations, sources,
      new MarkdownSkillWriter(), requestApproval),
    crystallizeMigration: new CrystallizeMigration(crystallizeFolders, approvals, solutions),
    proofs,
    importProofs: new ImportProofs(new MarkdownProofReader(), proofProposer),
    crystallizeProof: new CrystallizeProof(solutions, proofProposer),
    approveProofs: new ApproveProofs(approvals, proofs),
    deprecateProof: new DeprecateProof(proofs),
    findProofs,
    checkPlan: new CheckPlan(new PlanParser(), findProofs, proofs),
    cleanup,
    progress,
    sessionLog,
    qualityCheck: new RunQualityCheck(paths.work, new GitWorkingTreeSnapshot(runner), parts.sandbox, parts.restorer,
      parts.qualityRuns ?? NO_QUALITY_RUNS, profiles, new QualityGate(qualityPolicy), progress),
    applyProfiles: new ApplyProfiles(profiles),
    startDatabase: new StartDatabase(
      options.databaseServer ?? new DockerPostgresServer(runner, "aisdlc-postgres", "aisdlc-pgdata"),
      new EnvFileSettings(path.join(paths.home, ".env"))),
    migrateKnowledgeStore: new MigrateKnowledgeStore(new SqliteKnowledgeCopier(paths.database, db)),
    close: () => db.close(),
  };
}

/**
 * The clean-up's builds, tests and scans run in containers only (ADR 0008): one without network, one for the package
 * registries, one for SonarQube. Git, the push and `gh` run on the host with the engineer's own credentials.
 */
function createCleanup(
  paths: AppPaths, db: PostgresDatabase, mirror: GitRepoMirror, host: ExecFileRunner,
  parts: CleanupParts, fixLoop: SonarFixLoop, progress: ProgressHub, findDocReference: FindDocReference,
  profiles: FileProfileSource,
) {
  const policy = loadCleanupPolicy(paths.cleanupPolicy);
  const store = new PostgresCleanupStore(db);
  const folders = new CleanupFolders(paths.work);
  const git = new GitWorkspace(host);
  const measure = new MeasureWorkspace(parts.restorer, parts.gates, progress, profiles);
  const writer = new CleanupReportWriter();
  const classifier = new DiffClassifier(policy.patterns);
  return {
    analyze: new AnalyzeRepository(folders, store, mirror, git, parts.sandbox, measure,
      new CleanupPlanner(policy.limits, policy.order), writer, progress),
    next: new NextBatch(store, git, parts.formatters, progress),
    check: new CheckBatch(store, git, parts.sandbox, measure, classifier, fixLoop, policy.maxTries, progress),
    retry: new RetryBatch(store, fixLoop, progress),
    escalate: new EscalateBatch(store, git, parts.sandbox, measure, classifier, fixLoop, mirror, parts.gates, progress),
    skip: new SkipBatch(store, git, progress),
    finish: new FinishCleanup(folders, store, parts.gates, writer, fixLoop, git,
      parts.publisher ?? new GhPullRequestPublisher(host), findDocReference, progress),
    ci: new CheckCi(store, git, parts.ci ?? new GhCiChecks(host), fixLoop, policy.maxTries, progress),
    status: new CleanupStatus(store),
  };
}

function containerParts(paths: AppPaths, host: ExecFileRunner): CleanupParts {
  const catalog = new RunnerCatalog(paths.runners);
  const offline = new ContainerProcessRunner(host, catalog, { network: "none" });
  const online = new ContainerProcessRunner(host, catalog, { network: "bridge" });
  // The token is passed by name only: Docker reads it from the environment, so it never appears in an argument.
  const scanner = new ContainerProcessRunner(host, catalog,
    { network: "bridge", passEnvironment: ["SONAR_TOKEN"], reachHost: true });
  const sonar = new SonarClient({ hostUrl: process.env.SONAR_HOST_URL, token: process.env.SONAR_TOKEN });
  return {
    sandbox: offline,
    restorer: new DependencyRestorer(online),
    gates: new ContainerGateFactory({ offline, online, scanner }, sonar, new FileProfileSource(paths.profiles)),
    formatters: [new DotnetFormatter(offline), new EslintFormatter(offline)],
    qualityRuns: new ContainerQualityRunFactory({ offline, online, scanner }, sonar, new FileProfileSource(paths.profiles)),
  };
}

/** For `AppOptions.cleanup` without quality stages: `quality check` says so instead of running half a check. */
const NO_QUALITY_RUNS: IQualityRunFactory = {
  forRun: () => { throw new DomainError("No quality stages are configured for this app."); },
};

/** For gates given in `AppOptions.evaluators`: fakes that need no container and no packages. */
const ON_HOST = { sandbox: { ensureAvailable: () => Promise.resolve() }, restorer: { restore: () => Promise.resolve() } };
