import type { LinkedRepository } from "../../../domain/interfaces/repository/LinkedRepository.js";
import type { ILinkedRepositoryStore } from "../../../ports/interfaces/repository/ILinkedRepositoryStore.js";
import type { Row } from "../../types/postgres/Row.js";
import type { PostgresDatabase } from "./PostgresDatabase.js";

/** Linked folders by name. Names are matched without case, like folder names on Windows (unique on lower(name)). */
export class PostgresLinkedRepositoryStore implements ILinkedRepositoryStore {
  constructor(private readonly db: PostgresDatabase) {}

  async save(repository: LinkedRepository): Promise<void> {
    await this.db.query("INSERT INTO linked_repositories (name, path, linked_at) VALUES ($1, $2, $3)",
      [repository.name, repository.path, repository.linkedAt]);
  }

  async get(name: string): Promise<LinkedRepository | undefined> {
    const [row] = await this.db.query("SELECT * FROM linked_repositories WHERE lower(name) = lower($1)", [name]);
    return row ? toLinked(row) : undefined;
  }

  async all(): Promise<LinkedRepository[]> {
    return (await this.db.query("SELECT * FROM linked_repositories ORDER BY lower(name)")).map(toLinked);
  }

  async remove(name: string): Promise<boolean> {
    const rows = await this.db.query(
      "DELETE FROM linked_repositories WHERE lower(name) = lower($1) RETURNING name", [name]);
    return rows.length > 0;
  }
}

function toLinked(row: Row): LinkedRepository {
  return { name: String(row.name), path: String(row.path), linkedAt: String(row.linked_at) };
}
