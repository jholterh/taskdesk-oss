import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRef, fileLine, insertRef, parseFileLine, refParts } from './imagerefs.ts';

test('insertRef puts the label at the cursor with spaces around it', () => {
  assert.deepEqual(insertRef('', 0, 1), { text: '[image #1] ', caret: 11 });
  assert.deepEqual(insertRef('see', 3, 2), { text: 'see [image #2] ', caret: 15 });
  assert.deepEqual(insertRef('see  here', 4, 1), { text: 'see [image #1] here', caret: 14 });
  assert.equal(insertRef('ab', 99, 1).text, 'ab [image #1] ');
});

test('dropRef removes the label and moves later ones down', () => {
  assert.equal(dropRef('a [image #1] b [image #2] c [image #3] d', 2), 'a [image #1] b c [image #2] d');
  assert.equal(dropRef('[image #1] only', 1), 'only');
  assert.equal(dropRef('no labels', 1), 'no labels');
});

test('fileLine and parseFileLine round-trip, plain lines stay plain', () => {
  assert.equal(fileLine('/u/x.png', 2), '- /u/x.png (image #2)');
  assert.equal(fileLine('/u/x.pdf'), '- /u/x.pdf');
  assert.deepEqual(parseFileLine('- /u/x.png (image #2)'), { path: '/u/x.png', n: 2 });
  assert.deepEqual(parseFileLine('- /u/x.pdf'), { path: '/u/x.pdf' });
  assert.deepEqual(parseFileLine('  - /u/my file (1).png  '), { path: '/u/my file (1).png' });
});

test('refParts splits text around labels', () => {
  assert.deepEqual(refParts('see [image #1] and [image #12].'), ['see ', { n: 1 }, ' and ', { n: 12 }, '.']);
  assert.deepEqual(refParts('plain'), ['plain']);
});
