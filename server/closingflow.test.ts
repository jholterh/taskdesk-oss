// "I'm closing my computer" end to end in one process: a paired computer over the real channel (macagent.ts ↔
// macchannel.ts), tasks on it, closeComputer in the runner. An idle task moves with its unpushed work pushed from the
// folder on the computer; a working agent gets the closing note, is stopped when it does not end in time, and goes on
// on the server; no new turns go to the computer until it connects again.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-closeflow-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.TASKDESK_PEOPLE_HOME = path.join(dir, 'homes');
process.env.TASKDESK_MAC_FAILOVER = '0';
process.env.SHELL = '/bin/sh';
process.env.TASKDESK_CLOSE_WAIT_MS = '1500';
process.env.TASKDESK_ACCOUNT_TEST_TOKEN = 'tok-test-123';
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
fs.writeFileSync(
  path.join(data, 'people.json'),
  JSON.stringify({ people: [{ id: 'ann', name: 'Ann', logins: ['ann@example.com'], linuxUser: 'td-ann', admin: true, git: { name: 'ann', email: 'ann@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' }] }),
);
// The computer's `claude`: an agent that works on and on (it never ends its step by itself).
fs.mkdirSync(path.join(dir, '.local', 'bin'), { recursive: true });
fs.writeFileSync(path.join(dir, '.local', 'bin', 'claude'), '#!/bin/sh\nexec sleep 60\n', { mode: 0o755 });
const sock = path.join(dir, 'serve.sock');
process.env.TASKDESK_MAC_CHANNEL_URL = `ws+unix://${sock}:`;

const mc = await import('./macchannel.ts');
const agent = await import('./macagent.ts');
await import('./macplace.ts');
const store = await import('./store.ts');
const runner = await import('./runner.ts');
const placement = await import('./placement.ts');
const closing = await import('./closing.ts');
const { asPerson, saveSettings } = await import('./settings.ts');

mc.setWhois(async () => ({ node: { id: 'nMac', name: 'anns-mac' }, os: 'macOS', login: 'ann@example.com' }));
const { markSocketConn } = await import('./routes/router.ts');
const server = http.createServer((_q, r) => r.end());
server.on('connection', markSocketConn);
server.on('upgrade', (req, socket, head) => {
  req.headers['x-forwarded-for'] = '100.64.0.201';
  void mc.handleMacUpgrade(req, socket, head, { person: 'ann', actor: { kind: 'person', person: 'ann' } });
});
await new Promise<void>((r) => server.listen(sock, r));
after(() => {
  agent.stopMacAgent();
  server.close();
});

const until = async (fn: () => boolean, what: string, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

// The server's load and the folder, as the runner reads them.
let busy = true;
placement.placementDeps.load = () => ({ cpus: 8, cpuPct5: busy ? 95 : 10, memAvailableMb: 16_000, psiFull60: 0 });
placement.placementDeps.folder = async () => ({ git: true, origin: true, changed: 0, ahead: 0, upstream: true });
placement.LIMITS.macMemMb = 0; // the test machine's free memory must not decide
const cwd = path.join(dir, 'homes', 'td-ann', 'repo');
fs.mkdirSync(cwd, { recursive: true });
const newTask = (prompt = 'Fix the failing unit test') => store.createTask({ prompt, cwd, model: 'claude-sonnet-4-5', owner: 'ann', createdBy: { kind: 'person', person: 'ann' } } as Parameters<typeof store.createTask>[0]);
const say = (id: string, text: string) => asPerson('ann', () => runner.send(id, text, 'continue', 'person', undefined, { person: 'ann' }));
const texts = (id: string) => store.getEvents(id).map((e) => ('text' in e ? String(e.text) : ''));

test('pair the computer', async () => {
  agent.startMacAgent();
  await until(() => agent.macAgentStatus().state === 'waiting-for-ok', 'pending');
  mc.answerPairing('ann', true);
  await until(() => mc.macCanSpawn('ann'), 'connected with spawn');
});

// The task's folder on the computer: the computer's home is this test's HOME, so homes/td-ann/repo is <dir>/repo there.
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
const git = (where: string, ...a: string[]) => execFileSync('git', a, { cwd: where, env: gitEnv, encoding: 'utf8' }).trim();
const origin = path.join(dir, 'origin.git');
const onMac = path.join(dir, 'repo');

test('an idle task: its work left on the computer is pushed, it moves to the server and starts nothing', async () => {
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, onMac);
  git(onMac, 'checkout', '-q', '-b', 'feat');
  fs.writeFileSync(path.join(onMac, 'a.txt'), 'half done\n');
  const t = newTask();
  store.updateTask(t.id, { place: 'my-mac', sessionId: 's1', sessionPlace: 'my-mac', status: 'input', pending: 'reply' });
  const res = await runner.closeComputer('ann');
  assert.equal(res.length, 1);
  assert.deepEqual(res[0].wip, { kind: 'pushed', branch: `taskdesk/wip-${t.id}` });
  assert.equal(git(origin, 'show', `taskdesk/wip-${t.id}:a.txt`), 'half done');
  assert.equal(git(onMac, 'status', '--porcelain'), '?? a.txt', 'the checkout is as it was');
  const now = store.getTask(t.id)!;
  assert.equal(now.place, undefined);
  assert.equal(now.status, 'input', 'an idle task stays idle');
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'activity' && /Moved to .*closing the computer/.test(e.text)));
  assert.ok(texts(t.id).some((x) => x.includes(`to the branch \`taskdesk/wip-${t.id}\``)));
});

test('while closing, no new turn goes to the computer', async () => {
  asPerson('ann', () => saveSettings({ useMac: 'prefer' }));
  const t = newTask();
  const d = await runner.placeDecision(store.getTask(t.id)!, t.prompt);
  assert.notEqual(d?.where, 'mac');
  assert.match(d!.reason, /closing your computer/);
});

test('a working agent hears it, is stopped when it does not end in time, and goes on on the server', async () => {
  // The computer connects again: it takes turns again (onMacReady), so this one starts there.
  agent.stopMacAgent();
  await until(() => !mc.macConnected('ann'), 'offline');
  agent.startMacAgent();
  await until(() => mc.macCanSpawn('ann'), 'back');
  await until(() => !closingFlag(), 'closing mark cleared on connect');
  const t = newTask('Refactor the parser');
  store.updateTask(t.id, { place: 'my-mac' });
  void say(t.id, t.prompt);
  await until(() => runner.isRunning(t.id), 'working on the computer').catch((e) => {
    console.log(JSON.stringify(store.getEvents(t.id).map((x) => ('text' in x ? `${x.kind}: ${String(x.text).slice(0, 300)}` : x.kind))));
    throw e;
  });
  const started = Date.now();
  const res = await runner.closeComputer('ann');
  const mine = res.find((r) => r.taskId === t.id)!;
  assert.equal(mine.working, true);
  assert.equal(mine.stopped, true);
  assert.ok(Date.now() - started >= 1500, 'it got its time');
  const evs = store.getEvents(t.id);
  assert.ok(evs.some((e) => e.kind === 'user' && e.by === 'system' && /is closing the computer now.*Commit all your work in progress/.test(e.text)), 'the closing note');
  assert.ok(texts(t.id).some((x) => /moved to .*did not end within a minute and was stopped.*goes on here now/.test(x)));
  assert.ok(!evs.some((e) => e.kind === 'activity' && e.text === 'Stopped'), 'no plain "Stopped" row');
  await until(() => store.getEvents(t.id).some((e) => e.kind === 'user' && e.by === 'system' && /closed the computer, so this task moved to/.test(e.text)), 'the continue note');
  assert.equal(store.getTask(t.id)?.place, undefined, 'goes on on the server');
  runner.stop(t.id);
});

const closingFlag = () => closing.closingNow('ann');
