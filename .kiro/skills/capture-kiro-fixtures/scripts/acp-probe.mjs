// Drives `kiro-cli acp` over stdio and logs every JSON-RPC message to PROBE_LOG (default acp.log).
// It declares the userInput and specPhaseCheckpoints capabilities and answers _kiro/userInput from ANSWERS
// (a | separated list; CANCEL cancels). Env: MODE (config option mode), MODEL, LOAD (a session id to load), PROBE_LOG, ANSWERS.
// Usage, from a throwaway folder: node acp-probe.mjs "<prompt>"
// ACP probe v2: declares userInput + specPhaseCheckpoints, answers _kiro/userInput requests.
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
const cwd = process.cwd();
const logFile = process.env.PROBE_LOG || 'acp.log';
writeFileSync(logFile, '');
const log = (dir, m) => appendFileSync(logFile, dir + ' ' + JSON.stringify(m) + '\n');
const note = (s) => appendFileSync(logFile, '## ' + s + '\n');
const child = spawn('kiro-cli', ['acp', '--agent-engine', 'v3'], { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let nextId = 1; const pending = new Map();
const send = (obj) => { log('>>', obj); child.stdin.write(JSON.stringify(obj) + '\n'); };
const request = (method, params) => new Promise((res, rej) => { const id = nextId++; pending.set(id, { res, rej }); send({ jsonrpc: '2.0', id, method, params }); });
let buf = '';
const plan = (process.env.ANSWERS || '').split('|');
let ai = 0;
child.stderr.on('data', (d) => appendFileSync(logFile, '!! ' + d));
child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk) => {
  buf += chunk; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { appendFileSync(logFile, '?? ' + line + '\n'); continue; }
    log('<<', m);
    if (m.id !== undefined && m.method === undefined) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(m.error) : p.res(m.result); } continue; }
    if (m.method && m.id !== undefined) {
      if (m.method === 'session/request_permission') {
        const opts = m.params.options || [];
        const pick = opts.find((o) => o.optionId === 'accept') || opts[0];
        send({ jsonrpc: '2.0', id: m.id, result: { outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } } });
      } else if (m.method === '_kiro/userInput') {
        const ans = plan[ai++];
        note('USERINPUT question=' + JSON.stringify(m.params.question) + ' options=' + JSON.stringify((m.params.options||[]).map(o=>o.title)) + ' -> ' + JSON.stringify(ans));
        if (ans === undefined || ans === 'CANCEL') send({ jsonrpc: '2.0', id: m.id, result: { action: 'cancelled' } });
        else send({ jsonrpc: '2.0', id: m.id, result: { action: 'answered', answer: ans } });
      } else {
        send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'not supported' } });
      }
    }
  }
});
child.on('close', (code) => { appendFileSync(logFile, 'closed ' + code + '\n'); process.exit(0); });
const prompt = process.argv[2];
try {
  const init = await request('initialize', { protocolVersion: 1, clientInfo: { name: 'kiro-familiars', version: '0.1.0' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, _meta: { kiro: { userInput: true, specPhaseCheckpoints: true } } } });
  note('INIT ' + JSON.stringify(init).slice(0, 600));
  let sessionId = process.env.LOAD; if (sessionId) { note('LOADING'); const lr = await request('session/load', { sessionId, cwd, mcpServers: [] }); note('LOADED ' + JSON.stringify(lr).slice(0,300)); } else { const sess = await request('session/new', { cwd, mcpServers: [] }); sessionId = sess.sessionId; }
  note('SESSION ' + sessionId);
  if (process.env.MODE) await request('session/set_config_option', { sessionId, configId: 'mode', value: process.env.MODE });
  if (process.env.MODEL) await request('session/set_config_option', { sessionId, configId: 'model', value: process.env.MODEL });
  const res = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] });
  note('PROMPT DONE ' + JSON.stringify(res));
} catch (e) { note('ERR ' + JSON.stringify(e)); }
setTimeout(() => { child.kill(); process.exit(0); }, 500);


