import { z } from "zod";
import type { DocSource } from "../../../domain/interfaces/docs/DocSource.js";
import type { FrameworkRule } from "../../../domain/interfaces/docs/FrameworkRule.js";
import type { AnchorStyle } from "../../../domain/types/docs/AnchorStyle.js";
import type { ISourceCatalog } from "../../../ports/interfaces/docs/ISourceCatalog.js";
import { loadYaml } from "../../helpers/config/loadYaml.js";

const NAME = /^[a-z0-9-]+$/;

const Manifest = z.object({
  allowedHosts: z.array(z.string()),
  repositoryHosts: z.array(z.string()),
  frameworks: z.record(z.string().regex(NAME), z.object({
    languages: z.array(z.string().regex(NAME)).min(1),
    requires: z.string().regex(NAME).optional(),
    versionFrom: z.string().regex(NAME).optional(),
  })),
  anchorStyles: z.record(z.string(), z.enum(["hyphen", "underscore"])).default({}),
  sources: z.array(z.object({
    id: z.string().regex(NAME),
    framework: z.string().regex(NAME),
    version: z.coerce.string().regex(/^[a-z0-9.-]+$/),
    url: z.url(),
  })),
}).superRefine((m, ctx) => {
  for (const s of m.sources) {
    if (!(s.framework in m.frameworks)) {
      ctx.addIssue({ code: "custom", path: ["sources"], message: `Source ${s.id} has framework ${s.framework}, which is not under frameworks.` });
    }
  }
  const hosts = new Set(m.allowedHosts.map((h) => h.toLowerCase()));
  for (const host of Object.keys(m.anchorStyles)) {
    if (!hosts.has(host.toLowerCase())) {
      ctx.addIssue({ code: "custom", path: ["anchorStyles"], message: `Anchor style for ${host}, which is not in allowedHosts.` });
    }
  }
});

/** Reads `config/sources.yaml`. The schema check also keeps ids safe to use as file names. */
export class YamlSourceCatalog implements ISourceCatalog {
  private readonly manifest: z.infer<typeof Manifest>;

  constructor(file: string) {
    this.manifest = loadYaml(file, Manifest);
  }

  docHosts(): string[] {
    return this.manifest.allowedHosts;
  }

  repositoryHosts(): string[] {
    return this.manifest.repositoryHosts;
  }

  find(sourceId: string): DocSource | undefined {
    return this.manifest.sources.find((s) => s.id === sourceId);
  }

  all(): DocSource[] {
    return [...this.manifest.sources];
  }

  frameworks(): Readonly<Record<string, FrameworkRule>> {
    return this.manifest.frameworks;
  }

  anchorStyles(): Readonly<Record<string, AnchorStyle>> {
    return this.manifest.anchorStyles;
  }
}
