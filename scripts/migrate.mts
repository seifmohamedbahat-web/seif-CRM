import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import postgres from 'postgres';
import { applySchema } from '../src/lib/apply-schema';
import { schemaOptions } from '../src/lib/db-schema';
import { patient } from '../src/lib/net';

setDefaultAutoSelectFamilyAttemptTimeout(2500); // see src/lib/at-start.ts
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const remote = /supabase|pooler|neon|sslmode=require/.test(url);
const sql = postgres(url, { ssl: remote ? 'require' : false, prepare: false, max: 1, onnotice: () => {}, connection: schemaOptions(url) });
const schema = await patient(() => applySchema(sql, url), 5, 1500);
const [{ s }] = await patient(() => sql`select current_schema() s`, 5, 1500);
await sql.end();
if (s !== schema) { console.error(`The connection uses schema "${s}" instead of "${schema}". Use the Session pooler string (port 5432) from Supabase.`); process.exit(1); }
console.log(`✔ database ready (schema ${schema})`);
