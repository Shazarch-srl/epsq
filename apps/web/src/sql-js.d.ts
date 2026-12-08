/** The part of sql.js (MIT, no bundled types) the GeoPackage reader uses. */
declare module "sql.js" {
  export interface QueryExecResult {
    readonly columns: string[];
    readonly values: unknown[][];
  }
  export interface Database {
    exec(sql: string, params?: unknown[]): QueryExecResult[];
    close(): void;
  }
  export interface SqlJsStatic {
    readonly Database: new (data?: Uint8Array) => Database;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
