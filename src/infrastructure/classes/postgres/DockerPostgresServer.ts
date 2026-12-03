import pg from "pg";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { IDatabaseServer } from "../../../ports/interfaces/database/IDatabaseServer.js";
import type { ProcessResult } from "../../../ports/interfaces/process/ProcessResult.js";
import { toolFailure } from "../../../shared/helpers/process/toolFailure.js";
import type { ExecFileRunner } from "../process/ExecFileRunner.js";

/** PostgreSQL 19 on Debian 13, pinned by digest (never Alpine). */
const IMAGE = "postgres:19-trixie@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

const POLL_MS = 500;

const DOCKER_TIMEOUT_MS = 5 * 60_000;

/**
 * Runs PostgreSQL in a Docker container on this machine, published on 127.0.0.1 only. The password reaches the
 * container through the environment by name, so it never appears in a command line or a process list.
 * With a volume the data survives the container; without one (tests) it is thrown away with it.
 */
export class DockerPostgresServer implements IDatabaseServer {
  constructor(
    private readonly host: ExecFileRunner,
    private readonly container: string,
    private readonly volume: string | undefined,
    private readonly readyTimeoutMs = 60_000,
  ) {}

  async start(connectionUrl: string): Promise<void> {
    const url = new URL(connectionUrl);
    if (!LOCAL_HOSTS.has(url.hostname)) {
      throw new DomainError(`aisdlc only starts a local PostgreSQL server; ${url.hostname} is not this machine.`);
    }
    const running = await this.docker(["inspect", "--format", "{{.State.Running}}", this.container]);
    if (running.exitCode !== 0) await this.run(url);
    else if (running.stdout.trim() !== "true") this.check(await this.docker(["start", this.container]));
    await this.waitUntilReady(connectionUrl);
  }

  async stop(): Promise<void> {
    await this.docker(["rm", "--force", this.container]);
  }

  private async run(url: URL): Promise<void> {
    const env = {
      ...process.env,
      POSTGRES_USER: decodeURIComponent(url.username),
      POSTGRES_PASSWORD: decodeURIComponent(url.password),
      POSTGRES_DB: url.pathname.slice(1),
    };
    const result = await this.docker([
      "run", "--detach", "--name", this.container,
      "--publish", `127.0.0.1:${url.port || "5432"}:5432`,
      "--security-opt", "no-new-privileges",
      ...(this.volume ? ["--volume", `${this.volume}:/var/lib/postgresql`, "--restart", "unless-stopped"] : []),
      "--env", "POSTGRES_USER", "--env", "POSTGRES_PASSWORD", "--env", "POSTGRES_DB",
      IMAGE, "-c", "max_connections=500",
    ], env);
    if (result.exitCode !== 0) {
      // `docker run` creates the container before it binds the port; a container that never started is removed,
      // so the next attempt starts clean instead of reusing it. The data volume is kept.
      await this.stop();
      this.check(result);
    }
  }

  /** The server restarts once after its first initialization; it is ready when a real query succeeds over TCP. */
  private async waitUntilReady(connectionUrl: string): Promise<void> {
    const deadline = Date.now() + this.readyTimeoutMs;
    for (;;) {
      const client = new pg.Client({ connectionString: connectionUrl });
      try {
        await client.connect();
        await client.query("SELECT 1");
        return;
      } catch (error) {
        if (Date.now() >= deadline) {
          throw new DomainError(`PostgreSQL in ${this.container} did not become ready: ${String(error)}`);
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      } finally {
        await client.end().catch(() => undefined);
      }
    }
  }

  private check(result: ProcessResult): void {
    if (result.exitCode !== 0) throw new DomainError(toolFailure("docker", result.stderr));
  }

  private docker(args: string[], env?: NodeJS.ProcessEnv): Promise<ProcessResult> {
    return this.host.run("docker", args, process.cwd(), DOCKER_TIMEOUT_MS, env);
  }
}
