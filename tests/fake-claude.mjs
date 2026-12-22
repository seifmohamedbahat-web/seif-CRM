// Stands in for the real Claude Code in tests: reads the prompt from stdin and answers in stream-json.
import { writeFileSync } from 'node:fs';
let prompt = '';
for await (const c of process.stdin) prompt += c;
const say = (o) => console.log(JSON.stringify(o));
say({ type: 'system', subtype: 'init', session_id: 'sess-1' });
if (prompt.includes('NO CREDIT')) { say({ type: 'result', is_error: true, result: 'Credit balance is too low', session_id: 'sess-1' }); process.exit(1); }
say({ type: 'assistant', session_id: 'sess-1', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'index.html' } }] } });
writeFileSync('index.html', `<h1>built</h1><!-- ${JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env), prompt })} -->`);
if (prompt.includes('WRITE ENV')) writeFileSync('.env', 'KEY=1');
say({ type: 'result', is_error: false, result: 'Done', session_id: 'sess-1' });
