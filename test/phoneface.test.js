/** The phone page's sums (public/phoneface.js). */
const test = require('node:test');
const assert = require('node:assert/strict');
const Face = require('../public/phoneface.js');

test('a row says first what matters away from the desk: a question waiting, then work, then news', () => {
  assert.equal(Face.rowState({ asking: 1, mode: 'chat', unreadAt: 5 }).word, '在等你回答');
  assert.equal(Face.rowState({ mode: 'chat', unreadAt: 5 }).word, '在做');
  assert.equal(Face.rowState({ mode: 'idle', unreadAt: 5 }).word, '有新回覆');
  assert.equal(Face.rowState({ mode: 'idle', outside: 123 }).word, '在終端機');
  assert.equal(Face.rowState({ mode: 'idle' }).word, '');
  assert.equal(Face.rowState(null).word, '');
});

test('only Flaude\'s own conversations can be said to from the phone', () => {
  assert.equal(Face.canSay({ kind: 'conv' }), true);
  assert.equal(Face.canSay({ kind: 'session' }), false, 'no terminal has it open: read only');
  assert.equal(Face.canSay({ kind: 'session', live: true, pid: 7 }), false, 'open in a terminal: read only, followed');
  assert.equal(Face.canSay({ kind: 'conv', outside: 99 }), false, 'taken up in a terminal: said to there');
  assert.equal(Face.inTerminal({ kind: 'conv', outside: 99 }), true);
  assert.equal(Face.inTerminal({ kind: 'conv' }), false);
  assert.equal(Face.canSay(null), false);
});

test('the phone list holds only what can be answered from it', () => {
  const rows = [{ id: 'mine', kind: 'conv' }, { id: 'terminal', kind: 'session', live: true, unreadAt: 5 }, { id: 'old', kind: 'session' },
    { id: 'taken', kind: 'conv', outside: 99 }, { id: 'app', kind: 'session', live: true, app: 'https://claude.ai/code/session_1' }];
  assert.deepEqual(Face.answerable(rows).map((one) => one.id), ['mine', 'app'], 'one of the Claude App is answered over there, by its link');
  assert.equal(rows.length, 5, 'nothing is changed in place');
});

test('a permission on the phone is once or not at all', () => {
  assert.deepEqual(Face.phoneChoices({ form: 'permit', always: '這個專案都不再問' }).map((one) => one.choice), ['allow', 'deny']);
  assert.deepEqual(Face.phoneChoices({ form: 'plan' }).map((one) => one.choice), ['allow', 'deny']);
  assert.deepEqual(Face.phoneChoices({ form: 'question' }), []);
  assert.deepEqual(Face.phoneChoices(null), []);
});

test('items stream in: a new one is added, a known one replaced, a delta appended', () => {
  const items = [{ id: 'a', text: 'x' }];
  assert.deepEqual(Face.withItem(items, { id: 'b', text: 'y' }).map((one) => one.id), ['a', 'b']);
  assert.equal(Face.withItem(items, { id: 'a', text: 'z' })[0].text, 'z');
  assert.equal(Face.withDelta(items, 'a', 'yz')[0].text, 'xyz');
  assert.equal(items[0].text, 'x', 'nothing is changed in place');
});

test('a swipe is far enough and mostly across', () => {
  assert.equal(Face.swipeOf({ x: 10, y: 100 }, { x: 120, y: 120 }), 'back');
  assert.equal(Face.swipeOf({ x: 200, y: 100 }, { x: 60, y: 110 }), 'forward');
  assert.equal(Face.swipeOf({ x: 10, y: 100 }, { x: 60, y: 100 }), '', 'too short');
  assert.equal(Face.swipeOf({ x: 10, y: 100 }, { x: 110, y: 200 }), '', 'mostly down: a scroll');
});

test('the line grows one line at a time up to six, then scrolls', () => {
  assert.deepEqual(Face.lineHeightFor(44, 24, 20), { px: 44, scrolls: false });
  assert.deepEqual(Face.lineHeightFor(92, 24, 20), { px: 92, scrolls: false });
  assert.deepEqual(Face.lineHeightFor(400, 24, 20), { px: 164, scrolls: true });
});

test('the files to read are the desk\'s open ones, each once, by name', () => {
  const files = { 'f-1': { path: 'C:\\w\\shop\\README.md' }, 'f-2': { path: '/home/a/notes.txt' }, 'f-3': { path: '/home/a/notes.txt' }, bad: {} };
  assert.deepEqual(Face.filesOf(files).map((one) => one.name), ['README.md', 'notes.txt']);
  assert.deepEqual(Face.filesOf(undefined), []);
});

test('times are short', () => {
  const now = 10 * 86400000;
  assert.equal(Face.when(now - 10000, now), '剛剛');
  assert.equal(Face.when(now - 5 * 60000, now), '5 分');
  assert.equal(Face.when(now - 3 * 3600000, now), '3 小時');
  assert.equal(Face.when(now - 2 * 86400000, now), '2 天');
  assert.equal(Face.when(0, now), '');
});

test('phone: a short yes carries a chat to work; anything else is said to the chat', () => {
  ['要', '好', '好啊！', 'OK', '可以', '帶去', '要。'].forEach((yes) => assert.ok(Face.saysYes(yes), yes));
  ['不要', '先不要', '要怎麼做', '好像不對', '', '可以再解釋一下嗎'].forEach((no) => assert.ok(!Face.saysYes(no), no));
});

test('phone: a yes as it is really said, with a particle, a swear or a hurry around it', () => {
  ['要啦', '做啊', '快點', '要啦 靠杯 快點', '要啦靠杯快點', '好，做啊', '好好好', '對啊', '可以啊 快點啦', '帶過去啦', '馬上做', '開始吧', '要的', '趕快做', 'ok 做']
    .forEach((yes) => assert.ok(Face.saysYes(yes), yes));
  ['先不要做', '不要啦', '不要 快點', '要啦 但是先不要動資料庫', '靠杯', '靠杯 不要', '走開', '快走開', '對吧', '要嗎', '要?', '好了', '快點告訴我為什麼', '做什麼', '不用', '不可以', '要 不要', '馬上', '   ', '!!']
    .forEach((no) => assert.ok(!Face.saysYes(no), no));
});

test('phone pictures: a big one is made to fit 2048 on its longer side, a small one is left as it is', () => {
  assert.deepEqual(Face.fitPic(4032, 3024), { width: 2048, height: 1536, scaled: true });
  assert.deepEqual(Face.fitPic(1179, 2556), { width: 945, height: 2048, scaled: true });
  assert.deepEqual(Face.fitPic(800, 600), { width: 800, height: 600, scaled: false });
  assert.deepEqual(Face.fitPic(20000, 3), { width: 2048, height: 1, scaled: true }, 'never nothing');
});

test('phone pictures: only a small one of a kind the server takes goes as it came', () => {
  assert.equal(Face.keepsPic({ type: 'image/png', size: 300000 }, { scaled: false }), true);
  assert.equal(Face.keepsPic({ type: 'image/png', size: 300000 }, { scaled: true }), false);
  assert.equal(Face.keepsPic({ type: 'image/heic', size: 300000 }, { scaled: false }), false);
  assert.equal(Face.keepsPic({ type: 'image/png', size: 4 * 1024 * 1024 }, { scaled: false }), false);
});

test('phone pictures: the sentence names them as the desk does, and pictures alone are a sentence', () => {
  assert.equal(Face.withMarks('看這個', 2), '看這個\n[圖1] [圖2]');
  assert.equal(Face.withMarks('', 1), '[圖1]');
  assert.equal(Face.withMarks('只有字', 0), '只有字');
});

test('phone pictures: what goes with the sentence is what the server takes, as many as it takes', () => {
  const { MAX_IMAGES, checkImages } = require('../lib/images');
  assert.equal(Face.MAX_PICS, MAX_IMAGES);
  const pic = { n: 3, type: 'image/jpeg', data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(30)]).toString('base64'), url: 'blob:x' };
  assert.deepEqual(Face.picsBody([pic]), { images: [{ type: pic.type, data: pic.data }] });
  assert.equal(checkImages(Face.picsBody([pic]).images).ok, true);
  assert.deepEqual(Face.picsBody([]), {}, 'none: the request is as it always was');
});

test('the phone list: what something last happened in stands first, read or not', () => {
  const rows = [{ id: 'old-unread', at: 10, unreadAt: 11 }, { id: 'talking', at: 50 }, { id: 'new-answer', at: 20, unreadAt: 60 }, { id: 'none' }, { id: 'just-read', at: 5, unreadAt: 0, movedAt: 55 }];
  assert.deepEqual(Face.newestFirst(rows).map((one) => one.id), ['new-answer', 'just-read', 'talking', 'old-unread', 'none']);
  assert.equal(rows[0].id, 'old-unread', 'nothing is changed in place');
});

test('the phone list: a name without what Flaude put around it, and its project apart', () => {
  const title = (name) => Face.titleOf({ name });
  assert.equal(title('allbox · 從「YouTube tools」帶來 ⑂ ⑂ · 交辦 · 交辦 · 交…'), 'YouTube tools');
  assert.equal(title('現在是怎樣 靠杯喔 一堆聊天視窗（做事：flaude）'), '現在是怎樣 靠杯喔 一堆聊天視窗');
  assert.equal(title('[圖1] 這可以更像完整的卡吧'), '這可以更像完整的卡吧');
  assert.equal(title('# 商業戰略 V3'), '商業戰略 V3');
  assert.equal(title('改登入 ⑂ · 交辦'), '改登入');
  assert.equal(title('我想要做 學習版…'), '我想要做 學習版…', 'a name cut short keeps its mark');
  assert.equal(title('[圖1]'), '[圖1]', 'never nothing');
  assert.equal(Face.placeOf({ cwd: 'C:\\u\\.flaude\\tries\\t-1\\allbox' }), 'allbox');
  assert.equal(Face.placeOf({ cwd: '/home/a/shop/' }), 'shop');
  assert.equal(Face.placeOf({ chat: true, cwd: '/x/chat' }), '聊天');
  assert.deepEqual(Face.kindOf({ name: '改登入（做事：backend）', cwd: '/w/backend' }), { work: true, word: '做事', place: 'backend', hint: '叫它在 backend 做什麼' }, 'work says so, and where: two of one name are told apart where they are answered');
  assert.deepEqual(Face.kindOf({ name: '改登入', chat: true, cwd: '/x/chat' }), { work: false, word: '聊天', place: '', hint: '聊點什麼' });
  assert.deepEqual(Face.kindOf(null), { work: false, word: '', place: '', hint: '說點什麼' }, 'not known yet: neither');
});
