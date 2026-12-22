/** Runs once when the server starts. The work is in its own file, because this one is also built for a runtime without Node. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./lib/at-start')).atStart();
}
