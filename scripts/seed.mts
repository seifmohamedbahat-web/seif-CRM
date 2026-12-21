import postgres from 'postgres';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { schemaOptions } from '../src/lib/db-schema';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const remote = /supabase|pooler|neon|sslmode=require/.test(url);
const sql = postgres(url, { ssl: remote ? 'require' : false, prepare: false, onnotice: () => {}, connection: schemaOptions(url) });

const email = (process.env.OWNER_EMAIL || 'seifmohamedbahat@gmail.com').toLowerCase();
const generated = !process.env.OWNER_PASSWORD;
const password = process.env.OWNER_PASSWORD || randomBytes(9).toString('base64url');
const [existing] = await sql`select id from users where email = ${email}`;
if (existing) console.log(`• owner ${email} already exists — unchanged`);
else {
  await sql`insert into users (email, name, password_hash, role) values (${email}, 'Seif Mohamed', ${await bcrypt.hash(password, 11)}, 'owner')`;
  console.log(`✔ owner created: ${email}`);
  if (generated) console.log(`  temporary password: ${password}   (change it in Settings → Team)`);
}
await sql.end();
