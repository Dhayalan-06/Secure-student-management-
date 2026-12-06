import { DataSource } from 'typeorm';

type Handler = [RegExp, any | ((params: any[]) => any)];

/**
 * Test double for DataSource.query: each SQL statement is answered by the first handler whose
 * pattern matches it. Unmatched statements return []. transaction() runs the callback with the
 * same fake manager. Used by the attendance, condonation and hall-ticket specs.
 */
export function fakeDataSource(handlers: Handler[]) {
  const calls: { sql: string; params: any[] }[] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    const handler = handlers.find(([pattern]) => pattern.test(sql));
    if (!handler) return [];
    const result = typeof handler[1] === 'function' ? handler[1](params) : handler[1];
    if (result instanceof Error) throw result;
    return result;
  });
  const dataSource = { query, transaction: jest.fn(async (work: any) => work({ query })) } as unknown as DataSource;
  return { dataSource, query, calls, ran: (pattern: RegExp) => calls.filter((call) => pattern.test(call.sql)) };
}

export function pgError(code: string) {
  return Object.assign(new Error(`pg ${code}`), { code });
}
