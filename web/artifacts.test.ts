import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardOptionFor, chosenDesign, designPick, pageUrl, pickText } from './artifacts.ts';

const opts = [{ label: 'Sidebar bar' }, { label: 'Dashboard ring' }, { label: 'Own page' }];

test('pageUrl', () => {
  assert.equal(pageUrl({ task: 't1', name: 'usage', version: 3 }, 2), '/artifact/t1/usage/3/2');
});

test('designPick: label, number, own page', () => {
  assert.equal(designPick(opts, 'dashboard  RING', 0, 3), 1);
  assert.equal(designPick(opts, 3, 0, 3), 2);
  assert.equal(designPick(opts, '2', 0, 3), 1);
  assert.equal(designPick(opts, 4, 0, 3), -1);
  assert.equal(designPick(opts, 'nope', 0, 3), -1);
  assert.equal(designPick(opts, undefined, 2, 3), 2);
  // One shared page for all designs: no own page to fall back to.
  assert.equal(designPick(opts, undefined, 0, 1), -1);
  assert.equal(designPick([], 'x', 0, 1), -1);
});

test('pickText and the card option', () => {
  const a = { title: 'Usage', options: opts };
  assert.equal(pickText(a, 1), 'I choose design 2 of "Usage": Dashboard ring');
  const card = [{ label: 'Remind me', kind: 'remind' as const, at: '+1d' }, { label: 'Dashboard Ring', reply: 'ring it' }];
  assert.equal(cardOptionFor(card, a, 1)?.reply, 'ring it');
  assert.equal(cardOptionFor(card, a, 0), null);
  assert.equal(chosenDesign(card, a, 'ring it\n\nnote'), 1);
  assert.equal(chosenDesign(card, a, 'something else'), null);
});
