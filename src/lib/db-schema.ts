/**
 * On Supabase the CRM keeps its tables in their own schema, "crm". That way it never collides with tables you already
 * have in "public", and Supabase's public REST API cannot see it. Other databases use the default schema.
 * Set DATABASE_SCHEMA to choose another one.
 */
export const dbSchema = (url: string) => {
  const s = process.env.DATABASE_SCHEMA || (/supabase\.(co|com)/.test(url) ? 'crm' : 'public');
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('DATABASE_SCHEMA must be a simple lowercase name');
  return s;
};
/** Startup option understood by Postgres and by Supabase's pooler. */
export const schemaOptions = (url: string): Record<string, string> => (dbSchema(url) === 'public' ? {} : { options: `--search_path=${dbSchema(url)}` });
