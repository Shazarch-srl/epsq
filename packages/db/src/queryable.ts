/** The part of a pg Pool/Client this package needs; lets tests pass any compatible client. */
export interface Queryable {
  query<Row>(text: string, params?: readonly unknown[]): Promise<{ rows: Row[] }>;
}

/** A name quoted as an SQL identifier, for statements that take no parameters there. */
export const sqlIdentifier = (name: string): string => `"${name.replaceAll('"', '""')}"`;
