/**
 * TypeORM's PostgreSQL driver answers UPDATE/DELETE … RETURNING with [rows, affectedCount],
 * but INSERT/SELECT with the rows alone. This returns the rows in both cases.
 */
export function returnedRows<T = any>(result: any): T[] {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') return result[0];
  return Array.isArray(result) ? result : [];
}
