/**
 * The working line, pinned above the input while a tile is at work: what is happening now, in the person's
 * words, and how to stop it. A tile waiting on the person says that instead, with no key to stop.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { workingOf, frameState } = require('../public/working.js');

const busy = (patch) => ({ mode: 'turn', asking: 0, chat: false, ...patch });
const tool = (patch) => ({ kind: 'tool', name: 'Bash', summary: '跑測試', ...patch });

test('working: the running tool and its short description, else what Claude is at', () => {
  assert.deepEqual(workingOf(busy(), [{ kind: 'user' }, tool({})]), { words: 'Bash · 跑測試', stop: true });
  assert.deepEqual(workingOf(busy(), [{ kind: 'user' }, tool({ summary: '' })]), { words: 'Bash', stop: true });
  assert.deepEqual(workingOf(busy(), [{ kind: 'user' }, tool({ result: 'ok' })]), { words: 'Claude 正在做事', stop: true }, 'the tool is done: Claude is at work between steps');
  assert.equal(workingOf(busy(), [{ kind: 'user' }]).words, 'Claude 正在想');
  assert.equal(workingOf(busy(), [{ kind: 'user' }, { kind: 'text' }]).words, 'Claude 正在輸入');
  assert.equal(workingOf(busy(), [{ kind: 'user' }, tool({ result: 'ok' }), tool({ name: 'AskUserQuestion', asked: true })]).words, 'Claude 正在做事', 'a question\'s own tool line is not a step');
  const long = workingOf(busy(), [tool({ summary: 'x'.repeat(200) })]).words;
  assert.ok(long.length <= 90 && long.endsWith('…'));
});

test('working: waiting on the person, compacting, relaying and packing say so; idle says nothing', () => {
  assert.deepEqual(workingOf(busy({ asking: 1 }), [tool({})]), { words: 'Claude 在等你回答', stop: false });
  assert.equal(workingOf(busy({ doing: 'compacting' }), []).words, '正在壓縮這場對話');
  assert.equal(workingOf(busy({ mode: 'relay' }), []).words, '正在接力到新的一場');
  assert.equal(workingOf(busy({ mode: 'pack', chat: true }), []).words, '正在整理要帶去做事的重點');
  assert.equal(workingOf({ mode: 'idle' }, [tool({})]), null);
  assert.equal(workingOf(null, []), null);
});

test('working: the frame is at work, waiting on the person, or still', () => {
  assert.equal(frameState(busy()), 'work');
  assert.equal(frameState(busy({ asking: 2 })), 'ask');
  assert.equal(frameState({ mode: 'idle', asking: 0 }), '');
  assert.equal(frameState(null), '');
});
