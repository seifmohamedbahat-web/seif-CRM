import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const remote = /supabase|pooler|neon|sslmode=require/.test(url);
const sql = postgres(url, { ssl: remote ? 'require' : false, prepare: false, onnotice: () => {} });
await sql.unsafe(readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8'));
console.log('✔ schema applied');
await sql.end();
