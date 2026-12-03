import { randomBytes } from "node:crypto";
import { DomainError } from "../../../domain/classes/errors/DomainError.js";
import type { ISettingsFile } from "../../../ports/interfaces/config/ISettingsFile.js";
import type { IDatabaseServer } from "../../../ports/interfaces/database/IDatabaseServer.js";

const SETTING = "AISDLC_DATABASE_URL";

/** Not 5432 or 5433: those are where an installed PostgreSQL usually listens already. */
const DEFAULT_PORT = 5440;

/**
 * Starts the knowledge store. The first time, it makes a random password and, once the server is up, saves the
 * connection URL in `.env`; after that it reuses the URL. The URL holds the password, so it is never returned.
 */
export class StartDatabase {
  constructor(private readonly server: IDatabaseServer, private readonly settings: ISettingsFile) {}

  async execute(currentUrl: string | undefined, port?: string): Promise<{ created: boolean; port: string }> {
    if (currentUrl && port) {
      throw new DomainError(`${SETTING} is already set; --port only applies the first time. Change the URL in .env instead.`);
    }
    const url = currentUrl ?? this.newUrl(port);
    await this.server.start(url);
    if (!currentUrl) this.settings.set(SETTING, url);
    return { created: !currentUrl, port: new URL(url).port || "5432" };
  }

  private newUrl(port: string | undefined): string {
    const number = Number(port ?? DEFAULT_PORT);
    if (!Number.isInteger(number) || number < 1024 || number > 65535) {
      throw new DomainError(`--port must be a whole number from 1024 to 65535, not ${String(port)}.`);
    }
    const url = new URL(`postgresql://aisdlc@127.0.0.1:${String(number)}/aisdlc`);
    url.password = randomBytes(24).toString("base64url");
    return url.toString();
  }
}
