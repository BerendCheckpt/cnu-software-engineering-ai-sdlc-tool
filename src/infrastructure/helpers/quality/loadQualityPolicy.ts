import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { QualityPolicy } from "../../../domain/classes/quality/QualityPolicy.js";

const Severities = z.array(z.string().min(1));

/** Zero tolerance (ADR 0014): everything but INFO blocks. */
const Sonar = z.object({
  blockingSeverities: Severities.default(["BLOCKER", "HIGH", "MEDIUM", "LOW"]),
  reportedSeverities: Severities.default([]),
  maxFixAttempts: z.number().int().min(0).default(3),
});

/** Reads `config/quality.yaml`. Without the file the defaults apply: all but INFO blocks, three fix attempts. */
export function loadQualityPolicy(file: string): QualityPolicy {
  const raw = (existsSync(file) ? parse(readFileSync(file, "utf8")) : undefined) as { sonar?: unknown } | null | undefined;
  const sonar = Sonar.parse(raw?.sonar ?? {});
  return new QualityPolicy(sonar.blockingSeverities, sonar.reportedSeverities, sonar.maxFixAttempts);
}
