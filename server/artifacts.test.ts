import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { latestVersion, metaAspect, pageHtml, pageProblem, parseArtifactPath, pickReply, readRef, saveVersion, slugOf, withRuntime } from './artifacts.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'td-art-'));

test('slugOf makes a valid name', () => {
  assert.equal(slugOf('Nutzung der Anrufe: 5 Entwürfe'), 'nutzung-der-anrufe-5-entwurfe');
  assert.equal(slugOf('!!!'), 'page');
});

test('pageProblem: html only, inside the roots, symlinks resolved', () => {
  const home = tmp();
  const other = tmp();
  fs.writeFileSync(path.join(home, 'a.html'), '<p>a</p>');
  fs.writeFileSync(path.join(home, 'a.txt'), 'a');
  fs.writeFileSync(path.join(other, 'b.html'), '<p>b</p>');
  fs.symlinkSync(path.join(other, 'b.html'), path.join(home, 'link.html'));
  assert.equal(pageProblem(path.join(home, 'a.html'), [home]), null);
  assert.match(pageProblem(path.join(home, 'a.txt'), [home])!, /not an \.html/);
  assert.match(pageProblem(path.join(home, 'link.html'), [home])!, /outside/);
  assert.match(pageProblem(path.join(home, 'nope.html'), [home])!, /does not exist/);
});

test('saveVersion: versions count up, pages and options kept, runtime added when served', () => {
  const data = tmp();
  const src = tmp();
  fs.writeFileSync(path.join(src, '1.html'), '<!doctype html><html><head><meta name="taskdesk-embed-aspect" content="16:9"></head><body>one</body></html>');
  fs.writeFileSync(path.join(src, '2.html'), '<body>two</body>');
  const files = [path.join(src, '1.html'), path.join(src, '2.html')];
  const a = saveVersion({ task: 't1', name: 'usage', title: 'Usage', files, options: [{ label: 'Bar', pros: ['small'] }, { label: 'Ring' }] }, data);
  assert.equal(a.version, 1);
  assert.equal(a.aspect, '16:9');
  assert.equal(a.pages, 2);
  assert.equal(a.recommended, undefined);
  const r = saveVersion({ task: 't1', name: 'rec', title: 'R', files, options: [{ label: 'A' }, { label: 'B' }], recommended: 1, recommendation: ' B, plus A later ' }, data);
  assert.equal(r.recommended, 1);
  assert.equal(r.recommendation, 'B, plus A later');
  assert.equal(saveVersion({ task: 't1', name: 'rec', title: 'R', files, options: [{ label: 'A' }, { label: 'B' }], recommended: 5 }, data).recommended, undefined);
  const b = saveVersion({ task: 't1', name: 'usage', title: 'Usage', files: files.slice(0, 1) }, data);
  assert.equal(b.version, 2);
  assert.equal(latestVersion('t1', 'usage', data), 2);
  assert.deepEqual(readRef('t1', 'usage', 1, data)?.options?.[0], { label: 'Bar', pros: ['small'] });
  const html = pageHtml('t1', 'usage', 1, 1, data)!;
  assert.match(html, /taskdesk-runtime/);
  assert.match(html, /two/);
  assert.equal(pageHtml('t1', 'usage', 2, 1, data), null);
  assert.equal(pageHtml('../x', 'usage', 1, 0, data), null);
  assert.equal(readRef('t1', '../usage', 1, data), null);
});

test('withRuntime: into the head, theme unless the page turns it off', () => {
  assert.match(withRuntime('<html><head><title>x</title></head></html>'), /<head><style id="taskdesk-theme">[\s\S]*<title>/);
  const off = withRuntime('<head><meta name="taskdesk-theme" content="none"></head>');
  assert.doesNotMatch(off, /id="taskdesk-theme"/);
  assert.match(off, /taskdesk-runtime/);
  assert.match(withRuntime('<p>bare</p>'), /^<!doctype html><head>/);
});

test('parseArtifactPath, metaAspect, pickReply', () => {
  assert.deepEqual(parseArtifactPath('/artifact/t1/usage/3/0'), { task: 't1', name: 'usage', version: 3, page: 0 });
  assert.equal(parseArtifactPath('/artifact/t1/../3/0'), null);
  assert.equal(parseArtifactPath('/artifact/t1/Usage/3/0'), null);
  assert.equal(metaAspect('<meta name="taskdesk-embed-aspect" content="1:1">'), '1:1');
  assert.equal(metaAspect('<meta name="taskdesk-embed-aspect" content="3:7">'), null);
  const opts = [{ label: 'Bar' }, { label: 'Ring  chart' }];
  assert.equal(pickReply({ title: 'Usage', options: opts }, 0), 'I choose design 1 of "Usage": Bar');
});
