/** What one table copy did: rows copied, rows that failed, and why the first few failed. */
export interface TableCopy {
  table: string;
  copied: number;
  failed: number;
  errors: string[];
}
