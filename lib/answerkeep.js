/**
 * What a person keeps of an answer:
 * - block edits: a code or quote block's text as he changed it, for copy and send (public/blockedit.js). Kept with
 *   the conversation's own record (so they go when it goes), by answer and block, the newest EDITS_MAX of them.
 * - 存檔: an answer written as a markdown file into <data>/docs, with a short header saying when, where and what
 *   was asked. A file is never overwritten: the same name again is numbered.
 */
const fs = require('fs');
const path = require('path');
const { splitBlocks } = require('../public/md.js');

const EDITS_MAX = 100;
const EDIT_MAX = 20000;
const SLUG_MAX = 60;
const MSG_ID = /^i[0-9a-z]{1,16}-\d{1,9}$/;
const CONV_ID = /^c-[0-9a-z]{1,24}$/;

/** The edits with one set (a string) or taken back (null); past the cap the oldest go. */
function withBlockEdit(edits, key, text) {
  const { [key]: gone, ...rest } = edits || {};
  if (text === null) return rest;
  const all = Object.entries({ ...rest, [key]: text });
  return Object.fromEntries(all.slice(-EDITS_MAX));
}

/** @returns {{ok:true, value:{id:string, key:string, text:string|null}}|{ok:false, error:string}} */
function checkBlockEdit(body) {
  const { id, msg, i, text } = body || {};
  const fine = typeof id === 'string' && CONV_ID.test(id) && typeof msg === 'string' && MSG_ID.test(msg)
    && Number.isInteger(i) && i >= 0 && i < 1000 && (text === null || (typeof text === 'string' && text.length <= EDIT_MAX));
  return fine ? { ok: true, value: { id, key: `${msg}:${i}`, text } } : { ok: false, error: '這個區塊的修改不對' };
}

const two = (n) => String(n).padStart(2, '0');
const dayOf = (at) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

/** The first line that says something, markdown marks and fences left out. */
function firstWords(text) {
  const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !/^(```|~~~)/.test(line));
  return (lines[0] || '').replace(/^[#>\-*+\d.)\s]+/, '').replace(/[`*_~[\]()]/g, '');
}

/** 2026-12-14-first-words.md: letters and digits of any language kept, everything else one dash. */
function fileNameOf(text, at) {
  const slug = firstWords(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, SLUG_MAX).replace(/^-+|-+$/g, '');
  return `${dayOf(at)}-${slug || 'answer'}.md`;
}

/** The file: a short header (when, where, the question that led to it), then the answer as it was written. */
function docOf({ text, question, project, at }) {
  const asked = JSON.stringify(String(question || '').replace(/\s+/g, ' ').trim().slice(0, 300));
  return `---\ndate: ${dayOf(at)} ${two(at.getHours())}:${two(at.getMinutes())}\nproject: ${project}\nquestion: ${asked}\n---\n\n${String(text).trimEnd()}\n`;
}

/** Writes the file into <dataDir>/docs under a name not taken yet. @returns {string} its path */
function saveAnswerFile(dataDir, doc) {
  const dir = path.join(dataDir, 'docs');
  fs.mkdirSync(dir, { recursive: true });
  const name = fileNameOf(doc.text, doc.at);
  const stem = name.slice(0, -'.md'.length);
  for (let n = 1; n < 1000; n += 1) {
    const file = path.join(dir, n === 1 ? name : `${stem}-${n}.md`);
    try {
      fs.writeFileSync(file, docOf(doc), { flag: 'wx' });
      return file;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('同一天同樣開頭的檔案太多了');
}

/**
 * The answer as he sees it: each block he edited (public/blockedit.js) put back in its place, a quote with its
 * > marks again; everything else as Claude wrote it. Blocks are found in order, so two alike stay apart.
 */
function withEditsIn(text, msg, edits) {
  const source = String(text);
  let out = '';
  let cursor = 0;
  splitBlocks(source).forEach((block, i) => {
    const at = block.raw ? source.indexOf(block.raw, cursor) : -1;
    if (at < 0) return;
    const key = `${msg}:${i}`;
    const edited = Object.prototype.hasOwnProperty.call(edits || {}, key) && ['code', 'quote'].includes(block.type);
    const put = !edited ? block.raw : block.type === 'quote' ? edits[key].split('\n').map((line) => `> ${line}`).join('\n') : edits[key];
    out += source.slice(cursor, at) + put;
    cursor = at + block.raw.length;
  });
  return out + source.slice(cursor);
}

const SAVED_MAX = 200;
const project = (summary) => (summary.chat ? '聊天' : String(summary.cwd || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '聊天');

/**
 * The workspace's side: block edits and saved answers kept in a conversation's own record.
 * @param {{meta:(id:string)=>object|null, patchMeta:(id:string, patch:object)=>void, itemsOf:(id:string)=>object[],
 *   summary:(id:string)=>object, told:(id:string)=>void, keepAnswer?:(doc:object)=>string, now:()=>number}} deps
 */
function createAnswerKeep({ meta, patchMeta, itemsOf, summary, told, keepAnswer, now }) {
  function setBlockEdit({ id, key, text }) {
    const record = meta(id);
    if (!record) return false;
    patchMeta(id, { blockEdits: withBlockEdit(record.blockEdits, key, text) });
    told(id);
    return true;
  }

  /** @returns {{ok:true, path:string, already?:true}|{ok:false, error:string}} */
  function saveAnswer({ id, msg }) {
    const record = meta(id);
    if (!record || !keepAnswer) return { ok: false, error: '找不到這場對話' };
    const before = (record.saved || {})[msg];
    if (before && fs.existsSync(before)) return { ok: true, path: before, already: true };
    const items = itemsOf(id);
    const at = items.findIndex((item) => item.id === msg);
    if (at < 0 || items[at].kind !== 'text' || !String(items[at].text || '').trim()) return { ok: false, error: '只能存一則回答' };
    const asked = items.slice(0, at).reverse().find((item) => item.kind === 'user');
    let file;
    try {
      file = keepAnswer({ text: withEditsIn(items[at].text, msg, record.blockEdits), question: asked ? asked.text : '', project: project(summary(id)), at: new Date(now()) });
    } catch (err) { return { ok: false, error: `存不進去：${err.code || err.message}` }; }
    const saved = Object.fromEntries(Object.entries({ ...(record.saved || {}), [msg]: file }).slice(-SAVED_MAX));
    patchMeta(id, { saved });
    told(id);
    return { ok: true, path: file };
  }

  return { setBlockEdit, saveAnswer };
}

module.exports = { createAnswerKeep, withEditsIn, withBlockEdit, checkBlockEdit, fileNameOf, docOf, saveAnswerFile, EDITS_MAX, EDIT_MAX, MSG_ID };
