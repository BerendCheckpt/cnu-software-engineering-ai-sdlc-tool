import { randomBytes } from "node:crypto";
import type { TestProject } from "vitest/node";
import { DockerPostgresServer } from "../src/infrastructure/classes/postgres/DockerPostgresServer.js";
import { ExecFileRunner } from "../src/infrastructure/classes/process/ExecFileRunner.js";
import { freePort } from "./freePort.js";

declare module "vitest" {
  export interface ProvidedContext {
    /** The throw-away PostgreSQL 19 server of this test run; each test gets its own schema in it. */
    databaseUrl: string;
    /** The name of its container, for the tests of DockerPostgresServer itself. */
    databaseContainer: string;
  }
}

/** Starts one PostgreSQL 19 container without a volume for the whole run, and removes it afterwards. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const url = new URL(`postgresql://aisdlc@127.0.0.1:${String(await freePort())}/aisdlc`);
  url.password = randomBytes(18).toString("base64url");
  const container = `aisdlc-test-${randomBytes(4).toString("hex")}`;
  const server = new DockerPostgresServer(new ExecFileRunner(), container, undefined);
  await server.start(url.toString());
  project.provide("databaseUrl", url.toString());
  project.provide("databaseContainer", container);
  return () => server.stop();
}
