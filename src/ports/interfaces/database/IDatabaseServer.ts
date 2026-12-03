/** Runs the PostgreSQL server that holds the knowledge store. */
export interface IDatabaseServer {
  /** Starts the server for this connection URL (user, password, port and database), or reuses a running one. */
  start(connectionUrl: string): Promise<void>;
  /** Stops and removes the server; its data volume, if any, is kept. */
  stop(): Promise<void>;
}
