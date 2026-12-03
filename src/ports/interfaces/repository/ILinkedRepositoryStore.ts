import type { LinkedRepository } from "../../../domain/interfaces/repository/LinkedRepository.js";

export interface ILinkedRepositoryStore {
  save(repository: LinkedRepository): Promise<void>;
  get(name: string): Promise<LinkedRepository | undefined>;
  all(): Promise<LinkedRepository[]>;
  remove(name: string): Promise<boolean>;
}
