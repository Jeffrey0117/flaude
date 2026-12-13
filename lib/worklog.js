/**
 * The time record. Time is read from Claude Code's own transcripts (~/.claude/projects/<project>/<session>.jsonl,
 * every row carries its time), so it covers every conversation on the machine, the terminal's too, and not
 * only what this page saw. Two figures a day:
 *
 *   time present  every turn's stretch merged, gaps of a few minutes bridged: how long the person sat there
 *   AI time       each turn from its sentence to its last reply, summed: conversations side by side add up
 *
 * A day is kept in the data folder (worklog/<date>.json) and only ever added to: Claude Code prunes old
 * transcripts, the day stays. Reading is cheap: a transcript is read again only when it has grown, and then
 * only from its last turn on. Nothing here makes a request wait for a scan.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const Day = require('../public/day.js');
const { typedOf } = require('../public/preview.js');
const { findOnPath } = require('./claude');

const FIRST_SCAN_DAYS = 8;
const INDEX_VERSION = 2;
const STALE_MS = 45000;
const COMMITS_TTL_MS = 5 * 60000;
const GIT_MS = 4000;
const PROMPT_CHARS = 120;
const WEEK = 7;
const EDITS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
// Rows of type "user" that the person did not type: what Claude Code puts there itself.
const NOT_TYPED = /^(<(local-command|command-|system-reminder|task-notification|bash-|user-prompt-submit-hook)|\[(Image|Request interrupted))/;
const DAY_FILE = /^\d{4}-\d\d-\d\d\.json$/;

/** The sentence the person typed in a row, or null when the row is not one. */
function promptOf(row) {
  if (row.type !== 'user' || row.isMeta || row.isSidechain || row.isCompactSummary) return null;
  const content = row.message && row.message.content;
  if (Array.isArray(content) && content.some((part) => part && part.type === 'tool_result')) return null;
  const first = Array.isArray(content) ? content.find((part) => part && part.type === 'text') : null;
  const said = typeof content === 'string' ? content : first ? String(first.text || '') : '';
  if (!said.trim() || NOT_TYPED.test(said.trim())) return null;
  // Views of another model or a quote that Flaude put in front are not what was asked.
  const own = typedOf(said) || said.trim();
  return own.split('\n')[0].slice(0, PROMPT_CHARS);
}

/**
 * Whether a person began the turn: typed it at a terminal or over remote control. Claude Code marks each sentence
 * (`turnOrigin`, `origin.kind`: seen in 2.1.346); rows from before the marks are told by how the session was started.
 * What a program sent (`claude -p`: a hook, a schedule, an SDK caller) and what another Claude passed on are not.
 */
function humanRow(row) {
  const kind = row.origin && typeof row.origin === 'object' ? row.origin.kind : undefined;
  if (row.turnOrigin !== undefined || kind !== undefined) return row.turnOrigin === 'human' || kind === 'human';
  return row.entrypoint === 'cli' && row.rowSource !== 'recorded';
}

/** Reads rows one at a time; `turns()` gives the turns so far, the last of them perhaps still going on. */
function reader(title = '') {
  let closed = [];
  let open = null;
  let named = title;
  // A turn left running for hours was most likely left alone: it counts up to the cap.
  const capped = (turn) => ({ ...turn, end: Math.min(Math.max(turn.end, turn.start), turn.start + Day.TURN_CAP_MS) });
  const shut = () => { if (open) closed = closed.concat(capped(open)); open = null; };
  function take(line, offset = 0) {
    if (!line) return;
    let row = null;
    try { row = JSON.parse(line); } catch { return; }
    if (!row || typeof row !== 'object') return;
    if (row.type === 'ai-title' && typeof row.aiTitle === 'string') named = row.aiTitle.slice(0, PROMPT_CHARS);
    if (row.isSidechain) return;
    const at = Date.parse(row.timestamp);
    if (!Number.isFinite(at)) return;
    const prompt = promptOf(row);
    if (prompt !== null) { shut(); open = { start: at, end: at, cwd: typeof row.cwd === 'string' ? row.cwd : '', prompt, human: humanRow(row), tools: 0, edits: 0, offset }; return; }
    if (!open || row.type !== 'assistant') return;
    const used = (Array.isArray(row.message && row.message.content) ? row.message.content : []).filter((part) => part && part.type === 'tool_use');
    open = { ...open, end: at, tools: open.tools + used.length, edits: open.edits + used.filter((part) => EDITS.includes(part.name)).length };
  }
  return { take, title: () => named, openAt: () => (open ? open.offset : -1), turns: () => closed.concat(open ? [capped(open)] : []) };
}

/** @param {string[]} lines a transcript's rows  @returns {{turns:object[], title:string}} */
function turnsOf(lines) {
  const read = reader();
  lines.forEach((line) => read.take(line));
  return { turns: read.turns().map(({ offset, ...turn }) => turn), title: read.title() };
}

/** @param {Array<{start:number, end:number, project?:string}>} turns one day's  @returns the day's figures */
function figures(turns) {
  const spans = turns.reduce((made, turn) => Day.addSpan(made, turn.start, turn.end), []);
  const names = turns.map((turn) => turn.project || '').filter((name, i, all) => all.indexOf(name) === i);
  const projects = names.map((name) => {
    const own = turns.filter((turn) => (turn.project || '') === name);
    return { name, ms: own.reduce((sum, turn) => sum + (turn.end - turn.start), 0), turns: own.length };
  }).sort((a, b) => b.ms - a.ms);
  return { spans, presentMs: Day.presentMs(spans), aiMs: turns.reduce((sum, turn) => sum + (turn.end - turn.start), 0), turns: turns.length, projects };
}

/**
 * A day as it is shown: the person's own turns make the figures (time present, AI time, turns, projects); what ran
 * with nobody there (`by: 'auto'`) is added up apart. A turn kept before the two were told apart counts as the person's.
 */
function dayFigures(turns) {
  const auto = turns.filter((turn) => turn.by === 'auto');
  return { ...figures(turns.filter((turn) => turn.by !== 'auto')),
    unattended: { aiMs: auto.reduce((sum, turn) => sum + (turn.end - turn.start), 0), turns: auto.length } };
}

/** One transcript from a byte on, row by row. @returns {Promise<{bytes:number, failed:boolean}>} the bytes read, and whether reading broke off */
function readRows(file, from, onLine) {
  return new Promise((resolve) => {
    let carry = Buffer.alloc(0);
    let at = from;
    let bytes = 0;
    const stream = fs.createReadStream(file, { start: from });
    stream.on('data', (chunk) => {
      bytes += chunk.length;
      let rest = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      for (let cut = rest.indexOf(10); cut !== -1; cut = rest.indexOf(10)) {
        onLine(rest.toString('utf8', 0, cut), at);
        at += cut + 1;
        rest = rest.subarray(cut + 1);
      }
      carry = rest;
    });
    stream.on('error', () => resolve({ bytes, failed: true }));
    stream.on('end', () => { if (carry.length) onLine(carry.toString('utf8'), at); resolve({ bytes, failed: false }); });
  });
}

function runGit(cwd, args) {
  const git = findOnPath(process.env, process.platform === 'win32' ? ['git.exe'] : ['git']);
  if (!git) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(git, ['-C', cwd].concat(args), { windowsHide: true, timeout: GIT_MS, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

const readJson = (file) => { try { const value = JSON.parse(fs.readFileSync(file, 'utf8')); return value && typeof value === 'object' ? value : null; } catch { return null; } };
const baseName = (dir) => String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(dir);
const same = (a, b) => path.resolve(a || '.').toLowerCase() === path.resolve(b || '.').toLowerCase();

/**
 * @param {{projectsDir:string, dataDir:string, now?:()=>number, git?:(cwd:string, args:string[])=>Promise<string|null>,
 *   homeDir?:string, chatDir?:string, onChange?:()=>void, owns?:(sessionId:string)=>boolean}} deps projectsDir: Claude Code's transcripts;
 *   onChange: today's figures moved; owns: whether a session is one of this Flaude's own conversations
 */
function createWorklog({ projectsDir, dataDir, now = Date.now, git = runGit, homeDir = '', chatDir = '', onChange = () => {}, owns = () => false }) {
  const dir = path.join(dataDir, 'worklog');
  const indexFile = path.join(dir, 'index.json');
  const kept = readJson(indexFile);
  // A record of an older make is read again from the transcripts (the first scan's rules), so that what it kept is told apart too.
  let files = kept && kept.v === INDEX_VERSION && kept.files && typeof kept.files === 'object' ? kept.files : null;
  let places = kept && kept.places && typeof kept.places === 'object' ? kept.places : {};
  let days = {};
  let commitsKept = {};
  let scanning = null;
  let scannedAt = 0;
  let bytesRead = 0;
  let written = '';
  // A day's figures are worked out once for each state of the day: the bar asks for them often.
  const worked = new WeakMap();
  const figuresOf = (date) => { const day = dayOf(date); if (!worked.has(day)) worked.set(day, dayFigures(day.turns)); return worked.get(day); };

  const write = (file, value) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(value)); fs.renameSync(`${file}.tmp`, file); };
  const wrote = (file, value) => { try { write(file, value); return true; } catch { return false; } };
  // Days changed in memory and not on disk yet.
  let owed = [];
  function dayOf(date) {
    if (!days[date]) {
      const saved = readJson(path.join(dir, `${date}.json`));
      const turns = (saved && Array.isArray(saved.turns) ? saved.turns : []).filter((turn) => turn && typeof turn.id === 'string' && Number.isFinite(turn.start) && Number.isFinite(turn.end));
      days = { ...days, [date]: { date, turns } };
    }
    return days[date];
  }
  const dates = () => {
    let saved = [];
    try { saved = fs.readdirSync(dir).filter((name) => DAY_FILE.test(name)).map((name) => name.slice(0, -5)); } catch { saved = []; }
    return saved.concat(Object.keys(days).filter((date) => days[date].turns.length > 0 && !saved.includes(date))).sort();
  };

  /** Which project a folder is: its repository's name, or its own; a chat, or the home folder, by their names. */
  async function placeOf(cwd) {
    if (!cwd) return { name: '(不明)', root: '' };
    if (places[cwd]) return places[cwd];
    const chat = Boolean(chatDir) && same(cwd, chatDir);
    // A worktree is its repository: the folder that holds the shared .git names the project.
    const [top = '', common = ''] = chat ? [] : String((await git(cwd, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'])) || '').split('\n').map((line) => line.trim());
    const root = top;
    const shared = /[\\/]\.git$/.test(common) ? baseName(common.replace(/[\\/]\.git$/, '')) : '';
    const name = chat ? '聊天' : root ? shared || baseName(root) : homeDir && same(cwd, homeDir) ? '~' : baseName(cwd);
    places = { ...places, [cwd]: { name, root } };
    return places[cwd];
  }

  async function listTranscripts() {
    const folders = await fs.promises.readdir(projectsDir, { withFileTypes: true }).catch(() => []);
    const found = [];
    for (const folder of folders.filter((entry) => entry.isDirectory())) {
      const names = await fs.promises.readdir(path.join(projectsDir, folder.name)).catch(() => []);
      for (const name of names.filter((one) => one.endsWith('.jsonl'))) {
        const file = path.join(projectsDir, folder.name, name);
        const stat = await fs.promises.stat(file).catch(() => null);
        if (stat) found.push({ file, size: stat.size, mtimeMs: Math.floor(stat.mtimeMs) });
      }
    }
    return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  }

  /** Reads what one transcript has gained and puts its turns in their days. @returns {Promise<string[]>} the days touched */
  async function take(one, before, since = 0) {
    const restart = !before || one.size < before.offset;
    const read = reader(restart ? '' : before.title || '');
    const from = restart ? 0 : before.offset;
    const got = await readRows(one.file, from, (line, offset) => read.take(line, offset));
    bytesRead += got.bytes;
    // Not read to its end: nothing of it is taken, and it is read again from the same place next time.
    if (got.failed) return [];
    const session = path.basename(one.file, '.jsonl');
    const touched = [];
    for (const { offset, ...turn } of read.turns().filter((made) => made.start >= since)) {
      const place = await placeOf(turn.cwd);
      const made = { id: `${session}:${turn.start}`, session: session.slice(0, 8), title: read.title(), project: place.name, root: place.root,
        // The person's own: typed at a terminal, or said in one of this Flaude's conversations (which claude sees as a program's).
        by: turn.human || owns(session) ? 'you' : 'auto',
        start: turn.start, end: turn.end, prompt: turn.prompt, tools: turn.tools, edits: turn.edits };
      const date = Day.dateOf(made.start);
      const day = dayOf(date);
      days = { ...days, [date]: { date, turns: day.turns.filter((old) => old.id !== made.id).concat(made).sort((a, b) => a.start - b.start) } };
      touched.push(date);
    }
    // A turn still going on is read again from its sentence next time; everything before it is done with.
    files = { ...files, [one.file]: { size: one.size, mtimeMs: one.mtimeMs, offset: read.openAt() === -1 ? one.size : read.openAt(), title: read.title() } };
    return touched;
  }

  async function scanOnce() {
    const first = files === null;
    if (first) files = {};
    const horizon = now() - FIRST_SCAN_DAYS * 24 * 3600000;
    // The first time, a day from before that would be known only in part (what long conversations still hold of it): left out.
    const since = first ? Day.startOf(Day.dateOf(horizon)) : 0;
    const found = await listTranscripts();
    const today = Day.dateOf(now());
    const before = JSON.stringify(figuresOf(today));
    let touched = [];
    for (const one of found) {
      const known = files[one.file];
      if (known && known.size === one.size && known.mtimeMs === one.mtimeMs) continue;
      // The first time, only what was written lately is read: the rest is history this record never had.
      if (!known && one.mtimeMs < horizon) { files = { ...files, [one.file]: { size: one.size, mtimeMs: one.mtimeMs, offset: one.size, title: '' } }; continue; }
      touched = touched.concat(await take(one, known, since));
      await new Promise((resolve) => setImmediate(resolve));
    }
    const present = found.map((one) => one.file);
    files = Object.fromEntries(Object.entries(files).filter(([file]) => present.includes(file)));
    // A day that could not be written down (a full disk) is owed: until it is, the index does not say its transcripts are read.
    owed = owed.concat(touched).filter((date, i, all) => all.indexOf(date) === i).filter((date) => !wrote(path.join(dir, `${date}.json`), days[date]));
    scannedAt = now();
    const index = owed.length ? written : JSON.stringify({ v: INDEX_VERSION, files, places: Object.fromEntries(Object.entries(places).filter(([, place]) => place.root)) });
    if (index !== written && wrote(indexFile, JSON.parse(index))) written = index;
    // The commits are asked of git at most every few minutes (commits() keeps them), after the scan and not on a request.
    const counted = commitsKept[today] ? commitsKept[today].list.length : -1;
    const list = await commits(today).catch(() => []);
    if (first || list.length !== counted || JSON.stringify(figuresOf(today)) !== before) onChange();
  }

  /** Looks at the transcripts again. One scan at a time: asked for while one runs, it is that one. */
  function scan() {
    if (!scanning) scanning = scanOnce().catch(() => undefined).then(() => { scanning = null; });
    return scanning;
  }

  /** The commits of a day in the projects worked in that day (the person's own, where git knows who that is). */
  async function commits(date) {
    const held = commitsKept[date];
    if (held && now() - held.at < COMMITS_TTL_MS) return held.list;
    const roots = dayOf(date).turns.map((turn) => turn.root).filter((root, i, all) => root && all.indexOf(root) === i);
    const from = Day.startOf(date);
    const to = Day.endOf(date);
    const found = await Promise.all(roots.map(async (root) => {
      const me = ((await git(root, ['config', 'user.email'])) || '').trim();
      // git's --since goes by the day a commit was last committed (a rebase moves that), the list below by the day it
      // was made: so no end is given to git, and a commit made that day and rebased later is still found.
      const out = await git(root, ['log', '--all', '--no-merges', `--since=${new Date(from).toISOString()}`,
        '--format=%H%x09%at%x09%s'].concat(me ? [`--author=${me}`] : []));
      return String(out || '').split('\n').map((line) => /^([0-9a-f]{40})\t(\d+)\t(.*)$/.exec(line)).filter(Boolean)
        .map((hit) => ({ hash: hit[1].slice(0, 10), at: Number(hit[2]) * 1000, subject: hit[3].slice(0, PROMPT_CHARS), project: baseName(root) }));
    }));
    const list = found.flat().filter((one, i, all) => one.at >= from && one.at < to && all.findIndex((other) => other.hash === one.hash) === i).sort((a, b) => a.at - b.at);
    commitsKept = { ...commitsKept, [date]: { at: now(), list } };
    return list;
  }

  const brief = (date) => { const { presentMs, aiMs, turns } = figuresOf(date); return { date, presentMs, aiMs, turns }; };

  /** What the bar and the card show. Never waits: it answers with what is known and looks again when that is old. */
  function summary() {
    if (now() - scannedAt > STALE_MS) scan();
    const today = Day.dateOf(now());
    const made = figuresOf(today);
    const week = Array.from({ length: WEEK }, (_, i) => brief(Day.dateOf(Day.startOf(today) - (WEEK - 1 - i) * 24 * 3600000 + 12 * 3600000)));
    return { ready: scannedAt > 0, scannedAt, today: { date: today, presentMs: made.presentMs, aiMs: made.aiMs, turns: made.turns, projects: made.projects, unattended: made.unattended,
      commits: commitsKept[today] ? commitsKept[today].list.length : null }, week };
  }

  /** One day opened up: its turns by project, and its commits. null when the day has nothing. */
  async function record(date) {
    const day = dayOf(date);
    if (day.turns.length === 0) return null;
    const made = figuresOf(date);
    const projects = made.projects.map((project) => ({ ...project,
      turns: day.turns.filter((turn) => turn.by !== 'auto' && (turn.project || '') === project.name).map(({ start, end, prompt, session, title }) => ({ start, end, prompt, session, title })) }));
    return { date, title: Day.titleOf(date), presentMs: made.presentMs, aiMs: made.aiMs, turns: made.turns, projects, unattended: made.unattended, commits: await commits(date) };
  }

  return {
    scan, summary, record, commits, dates,
    day: (date) => { const { spans, presentMs, aiMs, projects } = figuresOf(date); return { date, turns: dayOf(date).turns, spans, presentMs, aiMs, projects }; },
    /** A day's stretches of time present, or null when this record has nothing for it. */
    spans: (date) => (figuresOf(date).spans.length ? figuresOf(date).spans : null),
    days: () => dates().map(brief),
    stats: () => ({ bytes: bytesRead, scannedAt }),
  };
}

module.exports = { createWorklog, turnsOf, figures, promptOf, FIRST_SCAN_DAYS };
