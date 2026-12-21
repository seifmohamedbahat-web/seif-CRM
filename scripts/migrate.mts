import postgres from 'postgres';
import { applySchema } from '../src/lib/apply-schema';
import { schemaOptions } from '../src/lib/db-schema';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const remote = /supabase|pooler|neon|sslmode=require/.test(url);
const connect = () => postgres(url, { ssl: remote ? 'require' : false, prepare: false, max: 1, onnotice: () => {}, connection: schemaOptions(url) });
const sql = connect();
const schema = await applySchema(sql, url);
await sql.end();
const check = connect();
const [{ s }] = await check`select current_schema() s`;
await check.end();
if (s !== schema) { console.error(`The connection uses schema "${s}" instead of "${schema}". Use the Session pooler string (port 5432) from Supabase.`); process.exit(1); }
console.log(`✔ database ready (schema ${schema})`);
