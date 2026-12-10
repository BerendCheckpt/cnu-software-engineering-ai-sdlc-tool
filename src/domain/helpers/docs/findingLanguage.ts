import { EXTENSION_LANGUAGES } from "../../constants/docs/EXTENSION_LANGUAGES.js";
import { RULE_PREFIX_LANGUAGES } from "../../constants/docs/RULE_PREFIX_LANGUAGES.js";
import { SOURCE_LANGUAGES } from "../../constants/docs/SOURCE_LANGUAGES.js";
import type { Finding } from "../../interfaces/cleanup/Finding.js";

/**
 * The programming language a finding is in: from its rule's repository (`javascript:S5852`), else from a source that
 * checks one language (`roslyn`), else from the file's extension. Undefined when none of them tells, so the finding
 * gets no documentation rather than documentation of another language.
 */
export function findingLanguage(finding: Finding): string | undefined {
  const colon = finding.rule.indexOf(":");
  const prefix = colon > 0 ? finding.rule.slice(0, colon).toLowerCase() : undefined;
  const byRule = prefix ? RULE_PREFIX_LANGUAGES[prefix] : undefined;
  if (byRule) return byRule;
  const bySource = SOURCE_LANGUAGES[finding.source.toLowerCase()];
  if (bySource) return bySource;
  const file = finding.file.replaceAll("\\", "/");
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? EXTENSION_LANGUAGES[name.slice(dot).toLowerCase()] : undefined;
}
