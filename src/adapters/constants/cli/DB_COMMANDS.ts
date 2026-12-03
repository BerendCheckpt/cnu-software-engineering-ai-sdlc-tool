import type { CliCommand } from "../../interfaces/cli/CliCommand.js";

const USAGE = "db up [--port <n>] | db migrate-from-sqlite";

/** The PostgreSQL knowledge store (ADR 0016): start it, and copy the knowledge from before it in once. */
export const DB_COMMANDS: CliCommand[] = [
  {
    name: "db",
    usage: USAGE,
    run: async (app, args) => {
      switch (args.positionals[0]) {
        case "up": {
          const { created, port } = await app.startDatabase.execute(process.env.AISDLC_DATABASE_URL, args.options.port);
          return created
            ? `Started PostgreSQL 19 on 127.0.0.1:${port} and saved AISDLC_DATABASE_URL in .env (not shown: it holds the password).`
            : `PostgreSQL 19 is running on 127.0.0.1:${port}.`;
        }
        case "migrate-from-sqlite": {
          const report = await app.migrateKnowledgeStore.execute();
          const lines = report.map((t) => `${t.table}: ${String(t.copied)} copied` +
            (t.failed ? `, ${String(t.failed)} failed (${t.errors.join("; ")})` : ""));
          const failed = report.reduce((sum, t) => sum + t.failed, 0);
          return [...lines, failed
            ? `${String(failed)} rows were not copied; ${app.paths.database} is unchanged.`
            : `Done. ${app.paths.database} is unchanged; it can be archived.`].join("\n");
        }
        default:
          throw new Error(`Use: ${USAGE}`);
      }
    },
  },
];
