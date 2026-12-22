import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type postgres from 'postgres';
import { dbSchema } from './db-schema';

/** Creates or updates every table. One transaction, so a failure changes nothing. Safe to run again. */
export async function applySchema(sql: ReturnType<typeof postgres>, url: string) {
  const schema = dbSchema(url);
  await sql.begin(async (tx) => {
    // Asked first, because "create schema if not exists" needs rights on the whole database even when the schema is there.
    await tx.unsafe(`do $$ begin if to_regnamespace('${schema}') is null then create schema ${schema}; end if; end $$; set local search_path to ${schema};`);
    await tx.unsafe(readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8'));
  });
  return schema;
}
