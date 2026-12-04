import path from "node:path";
import { describe, expect, it } from "vitest";
import { UrlPolicy } from "../src/domain/classes/security/UrlPolicy.js";
import { YamlSourceCatalog } from "../src/infrastructure/classes/docs/YamlSourceCatalog.js";

describe("the shipped documentation sources", () => {
  const catalog = new YamlSourceCatalog(path.resolve("config", "sources.yaml"));

  it("lists each source once, and only on an allowed host", () => {
    const sources = catalog.all();
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
    const policy = new UrlPolicy(catalog.docHosts());
    for (const source of sources) expect(() => policy.check(source.url)).not.toThrow();
  });

  it("covers .NET 11 and C# 15, so they can be requested for download", () => {
    const ids = (framework: string, version: string) =>
      catalog.all().filter((s) => s.framework === framework && s.version === version).map((s) => s.id);
    expect(ids("dotnet", "11")).toEqual(["dotnet-11-overview", "dotnet-11-sdk", "dotnet-11-runtime", "dotnet-11-libraries",
      "dotnet-11-compat"]);
    expect(ids("aspnetcore", "11")).toEqual(["aspnetcore-11", "aspnetcore-migrate-10-to-11"]);
    expect(ids("csharp", "15")).toEqual(["csharp-15"]);
  });
});
