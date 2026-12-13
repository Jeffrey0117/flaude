/**
 * 接力: when a conversation carries too much, move to a fresh one without the person noticing.
 *   1. ask the current conversation to write a baton        (phase 'baton')
 *   2. save it, start a new conversation whose first message is the baton (phase 'handoff')
 *   3. only when the new one has answered do we switch over.
 * Any failure or a 90 s timeout leaves everything in the old conversation. Messages sent
 * meanwhile stay in the queue the whole time, so none can be lost.
 */
const BATON_PROMPT = [
  '（這一句是 Flaude 自動送的，不是使用者說的。）這場對話背的東西太重了，要換到一場新的對話接著做。',
  '請寫一根接力棒，讓接手的人不用回頭問就能繼續：',
  '1. 正在做什麼',
  '2. 已經決定的事',
  '3. 還欠的（沒做完的、還沒回答的）',
  '4. 動過的檔案和路徑',
  '5. 使用者最近幾句原話（照抄）',
  '600 字以內，純文字。不要用任何工具，不要寫別的。',
].join('\n');

const MIN_BATON_CHARS = 20;

function handoffMessage(baton) {
  return [
    '（這一句是 Flaude 自動送的。）你在接手一場進行中的對話：前一場太重，所以換到這一場。',
    '下面是前一場寫的接力棒。使用者看不到這次換場，接下來的訊息會直接進來，請照接力棒的狀態接著做。',
    '現在只回「收到」兩個字，不要用任何工具。',
    '',
    '---',
    baton,
  ].join('\n');
}

/**
 * @param {object} host what the conversation lends: state(), active(), open(), promote(), failed(), dropActive()
 * @param {{saveBaton:(text:string)=>string, batonTimeoutMs:number, drainTimeoutMs:number}} opts
 */
function createRelay(host, { saveBaton, batonTimeoutMs, drainTimeoutMs }) {
  let phase = 'off';
  let run = { from: 0, deltas: '', fulls: '', baton: '', landed: 0 };
  let incoming = null;
  let timer = null;

  function arm(ms, fn) {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
    if (timer.unref) timer.unref();
  }

  function fail() {
    clearTimeout(timer);
    if (incoming) incoming.proc.close();
    incoming = null;
    phase = 'off';
    host.failed();
  }

  function start() {
    phase = 'baton';
    run = { from: host.state().baggage, deltas: '', fulls: '', baton: '', landed: 0 };
    host.active().proc.send(BATON_PROMPT);
    arm(batonTimeoutMs, onBatonTimeout);
  }

  function onBatonTimeout() {
    // The baton round is still going: ask claude to stop it, then wait briefly for the round to end.
    phase = 'drain';
    const session = host.active();
    if (session) session.proc.interrupt();
    arm(drainTimeoutMs, () => { host.dropActive(); fail(); });
  }

  function afterBaton(op) {
    const baton = (run.deltas || run.fulls).trim();
    if (op.isError || baton.length < MIN_BATON_CHARS) return fail();
    try { saveBaton(baton); } catch { return fail(); }
    run = { ...run, baton };
    incoming = host.open();
    incoming.proc.send(handoffMessage(baton));
    phase = 'handoff';
    return arm(batonTimeoutMs, fail);
  }

  /** Rows from the old conversation while a relay is in progress. Nothing here reaches the page. */
  function onActiveOp(op) {
    if (phase === 'drain') { if (op.op === 'done') fail(); return; }
    if (phase !== 'baton') return;
    if (op.op === 'textDelta') run = { ...run, deltas: run.deltas + op.text };
    else if (op.op === 'textFull') run = { ...run, fulls: run.fulls + op.text };
    else if (op.op === 'done') afterBaton(op);
  }

  /** Rows from the new conversation answering the baton. */
  function onIncomingOp(op) {
    if (phase !== 'handoff') return;
    if (op.op === 'usage' && op.carried) run = { ...run, landed: op.carried };
    if (op.op !== 'done') return;
    if (op.isError) { fail(); return; }
    clearTimeout(timer);
    const session = incoming;
    incoming = null;
    phase = 'off';
    host.promote(session, { from: run.from, baggage: run.landed, baton: run.baton });
  }

  return {
    start,
    onActiveOp,
    onIncomingOp,
    owns: (key) => Boolean(incoming) && incoming.key === key,
    onActiveExit: () => { if (phase !== 'off') fail(); },
    onIncomingExit: () => { if (phase === 'handoff') { incoming = null; fail(); } },
    stop: () => { clearTimeout(timer); if (incoming) incoming.proc.close(); incoming = null; phase = 'off'; },
    phase: () => phase,
  };
}

module.exports = { createRelay, handoffMessage, BATON_PROMPT };
