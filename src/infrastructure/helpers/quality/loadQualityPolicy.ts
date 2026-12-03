import { existsSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { QualityPolicy } from "../../../domain/classes/quality/QualityPolicy.js";

const Severities = z.array(z.string().min(1));

const upper = (list: string[]) => list.map((s) => s.trim().toUpperCase());

/**
 * ADR 0014: BLOCKER and HIGH always block and INFO never counts, whatever the file says. MEDIUM and LOW block by
 * default; an engineer may leave them out, here or per run with `--severity`.
 */
const Sonar = z.object({
  blockingSeverities: Severities.default(["BLOCKER", "HIGH", "MEDIUM", "LOW"])
    .refine((s) => upper(s).includes("BLOCKER") && upper(s).includes("HIGH"), "blockingSeverities must include BLOCKER and HIGH")
    .refine((s) => !upper(s).includes("INFO"), "INFO never blocks; leave it out of blockingSeverities"),
  reportedSeverities: Severities.default([])
    .refine((s) => !upper(s).includes("INFO"), "INFO is always ignored; leave it out of reportedSeverities"),
  maxFixAttempts: z.number().int().min(0).default(3),
});

/** Reads `config/quality.yaml`. Without the file the defaults apply: BLOCKER to LOW block, three fix attempts. */
export function loadQualityPolicy(file: string): QualityPolicy {
  const raw = (existsSync(file) ? parse(readFileSync(file, "utf8")) : undefined) as { sonar?: unknown } | null | undefined;
  const sonar = Sonar.parse(raw?.sonar ?? {});
  return new QualityPolicy(sonar.blockingSeverities, sonar.reportedSeverities, sonar.maxFixAttempts);
}
