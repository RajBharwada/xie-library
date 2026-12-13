import type { QueryConfig, QueryResult, QueryResultRow } from 'pg';

export interface DatabaseQueryable {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
}

export interface ExtendedQueryConfig extends QueryConfig<unknown[]> {
  queryMode: 'extended';
}

export function createQueryConfig(
  text: string,
  values: readonly unknown[] = [],
): ExtendedQueryConfig {
  return {
    text,
    values: [...values],
    queryMode: 'extended',
  };
}

export type TransactionIsolationLevel = 'read committed' | 'repeatable read' | 'serializable';

export interface TransactionOptions {
  isolationLevel?: TransactionIsolationLevel;
  readOnly?: boolean;
}

export type TransactionOperation<T> = (transaction: DatabaseQueryable) => Promise<T>;
