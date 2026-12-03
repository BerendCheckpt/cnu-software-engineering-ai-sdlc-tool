import type { Row } from "./Row.js";

/** Runs one parameterized statement and returns its rows; inside a transaction it runs on that transaction. */
export type Query = (sql: string, params?: readonly unknown[]) => Promise<Row[]>;
