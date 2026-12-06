// "I'm closing my computer" (closing.ts): the script that pushes what is left in a folder, run against real git
// repositories with a bare origin; its result line; the closing mark the placement reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearClosing, closingNow, markClosing, parseWip, wipBranch, wipLine, wipScript } from './closing.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-closing-'));
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null' };
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env, encoding: 'utf8' }).trim();
let n = 0;
/** A clone of a fresh bare origin with one commit on main, pushed. */
function repo(): { dir: string; origin: string } {
  const base = path.join(root, String(++n));
  const origin = path.join(base, 'origin.git');
  const dir = path.join(base, 'work');
  fs.mkdirSync(base);
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(base, 'clone', '-q', origin, dir);
  git(dir, 'checkout', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'secret.env\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'remote', 'set-head', 'origin', 'main');
  return { dir, origin };
}
const run = (dir: string, id = 'task1') => {
  const r = spawnSync('bash', ['-c', wipScript(dir, id, "WIP: it's a test")], { env, encoding: 'utf8' });
  return parseWip(r.stdout, r.status);
};

test('clean folder: nothing to push', () => {
  const { dir } = repo();
  assert.deepEqual(run(dir), { kind: 'clean' });
});

test('not a git folder, or gone', () => {
  const d = path.join(root, 'plain');
  fs.mkdirSync(d);
  assert.deepEqual(run(d), { kind: 'nogit' });
  assert.deepEqual(run(path.join(root, 'nothing-here')), { kind: 'nogit' });
});

test('uncommitted work: a commit on the wip branch; the checkout, index and branch stay as they were', () => {
  const { dir, origin } = repo();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'new\n');
  fs.writeFileSync(path.join(dir, 'secret.env'), 'KEY=1\n');
  fs.writeFileSync(path.join(dir, 'staged.txt'), 'staged\n');
  git(dir, 'add', 'staged.txt');
  const before = { head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain'), branch: git(dir, 'branch', '--show-current') };
  assert.deepEqual(run(dir), { kind: 'pushed', branch: wipBranch('task1') });
  assert.deepEqual({ head: git(dir, 'rev-parse', 'HEAD'), status: git(dir, 'status', '--porcelain'), branch: git(dir, 'branch', '--show-current') }, before);
  const files = git(origin, 'ls-tree', '-r', '--name-only', 'taskdesk/wip-task1').split('\n').sort();
  assert.deepEqual(files, ['.gitignore', 'a.txt', 'new.txt', 'staged.txt'], 'ignored files stay out');
  assert.equal(git(origin, 'show', 'taskdesk/wip-task1:a.txt'), 'two');
  assert.equal(git(origin, 'rev-parse', 'taskdesk/wip-task1^'), before.head, 'on top of HEAD');
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'taskdesk/wip-task1'), "WIP: it's a test");
});

test('commits not pushed on a feature branch: that branch is pushed', () => {
  const { dir, origin } = repo();
  git(dir, 'checkout', '-q', '-b', 'feat');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'b');
  assert.deepEqual(run(dir), { kind: 'pushed', branch: 'feat' });
  assert.equal(git(origin, 'rev-parse', 'feat'), git(dir, 'rev-parse', 'HEAD'));
  // Pushed with an upstream now: clean.
  git(dir, 'branch', '-q', '--set-upstream-to=origin/feat');
  assert.deepEqual(run(dir), { kind: 'clean' });
});

test('commits not pushed on the default branch: they go to the wip branch, never to main', () => {
  const { dir, origin } = repo();
  const main0 = git(origin, 'rev-parse', 'main');
  fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'c');
  assert.deepEqual(run(dir, 't2'), { kind: 'pushed', branch: 'taskdesk/wip-t2' });
  assert.equal(git(origin, 'rev-parse', 'main'), main0);
  assert.equal(git(origin, 'rev-parse', 'taskdesk/wip-t2'), git(dir, 'rev-parse', 'HEAD'));
});

test('a push that fails says why', () => {
  const { dir, origin } = repo();
  fs.rmSync(origin, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x\n');
  const r = run(dir);
  assert.equal(r.kind, 'failed');
  assert.ok(r.reason && r.reason.length > 0);
});

test('result lines', () => {
  assert.deepEqual(parseWip('noise\npushed feat\n', 0), { kind: 'pushed', branch: 'feat' });
  assert.deepEqual(parseWip('', null), { kind: 'failed', reason: 'the computer did not answer' });
  assert.deepEqual(parseWip('', 2), { kind: 'failed', reason: 'exit 2' });
  assert.match(wipLine({ kind: 'pushed', branch: 'taskdesk/wip-x' }, '/Users/a/repo'), /pushed .* to the branch `taskdesk\/wip-x`/);
  assert.match(wipLine({ kind: 'failed', reason: 'no origin' }, '/Users/a/repo'), /could not push .*no origin/);
  assert.equal(wipLine({ kind: 'clean' }, '/x'), '');
});

test('closing mark: on until cleared or expired', () => {
  assert.equal(closingNow('ann'), false);
  markClosing('ann');
  assert.equal(closingNow('ann'), true);
  assert.equal(closingNow('bob'), false);
  clearClosing('ann');
  assert.equal(closingNow('ann'), false);
  markClosing(null, -1);
  assert.equal(closingNow(null), false, 'expired');
});

test('the mobile app may press it (phone listener allowlist); pairing stays on the web', async () => {
  const { allowed } = await import('./mobile.ts');
  assert.equal(allowed('POST', ['api', 'mac', 'closing']), true);
  assert.equal(allowed('GET', ['api', 'mac', 'closing']), false);
  assert.equal(allowed('POST', ['api', 'mac', 'pairing']), false);
});
