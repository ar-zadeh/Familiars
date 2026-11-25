// Saves one Kiro hook payload as a JSON file and exits 0 without printing anything.
// Hook command: node log-hook.mjs <Trigger> <category or -> <output folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [trigger = 'Unknown', category = '-', outDir = '.'] = process.argv.slice(2);
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  try {
    let payload;
    try { payload = JSON.parse(input); } catch { payload = { raw: input }; }
    mkdirSync(outDir, { recursive: true });
    const suffix = category === '-' ? '' : `-${category}`;
    writeFileSync(
      join(outDir, `${Date.now()}-${process.pid}-${trigger}${suffix}.json`),
      JSON.stringify({ trigger, category, userPromptEnv: process.env.USER_PROMPT ?? null, payload }, null, 2),
    );
  } catch { /* never disturb Kiro */ }
  process.exit(0);
});
setTimeout(() => process.exit(0), 3000).unref();