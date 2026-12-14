'use strict';
// Parsing and minimal in-place editing of the markdown task file.
// All edits are done on the raw bytes so nothing else in the file changes
// (line endings, BOM, trailing whitespace, other content).

const ITEM_RE = /^(\s*)[-*+] \[( |x|X)\] ?(.*)$/;
const HEADING_RE = /^##\s+(.+?)\s*#*\s*$/;

/** Split a buffer into lines, remembering each line's byte offset. */
function splitLines(buf) {
  const lines = [];
  let start = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === 0x0a) {
      let end = i;
      if (end > start && buf[end - 1] === 0x0d) end--;
      if (i < buf.length || end > start) lines.push({ start, end });
      start = i + 1;
    }
  }
  return lines;
}

function lineText(buf, l) {
  let s = buf.toString('utf8', l.start, l.end);
  if (l.start === 0 && s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s;
}

/** Turn inline markdown into plain display text. */
function cleanText(s) {
  return s
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')   // [[target|alias]]
    .replace(/\[\[([^\]]+)\]\]/g, '$1')              // [[target]]
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')       // [text](url)
    .replace(/(\*\*|__|~~|==|`)/g, '')               // emphasis markers
    .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function parse(buf) {
  const lines = splitLines(buf);
  const sections = [];
  let current = null;
  let inFront = false;
  let inFence = false;
  lines.forEach((l, idx) => {
    const text = lineText(buf, l);
    if (idx === 0 && text.trim() === '---') { inFront = true; return; }
    if (inFront) { if (text.trim() === '---') inFront = false; return; }
    if (/^\s*(```|~~~)/.test(text)) { inFence = !inFence; return; }
    if (inFence) return;
    const h = HEADING_RE.exec(text);
    if (h) { current = { name: cleanText(h[1]), items: [] }; sections.push(current); return; }
    const m = ITEM_RE.exec(text);
    if (m) {
      const display = cleanText(m[3]);
      if (!display) return;
      if (!current) { current = { name: 'Tasks', items: [] }; sections.push(current); }
      current.items.push({ line: idx, raw: text, text: display, done: m[2] !== ' ' });
    }
  });
  return { sections };
}

/**
 * Toggle the checkbox on `line` (0-based). `raw` is the line text the caller saw; if the
 * file changed underneath, the same text is looked up on the nearest line instead.
 * Returns the new buffer, or null if the item can no longer be found.
 */
function toggle(buf, line, raw) {
  const lines = splitLines(buf);
  let idx = -1;
  if (lines[line] && lineText(buf, lines[line]) === raw) idx = line;
  else {
    let best = Infinity;
    lines.forEach((l, i) => {
      if (lineText(buf, l) === raw && Math.abs(i - line) < best) { best = Math.abs(i - line); idx = i; }
    });
  }
  if (idx < 0) return null;
  const l = lines[idx];
  for (let i = l.start; i + 2 < l.end; i++) {
    if (buf[i] === 0x5b && buf[i + 2] === 0x5d) {          // "[" ? "]"
      const c = buf[i + 1];
      if (c !== 0x20 && c !== 0x78 && c !== 0x58) return null;
      const out = Buffer.from(buf);
      out[i + 1] = c === 0x20 ? 0x78 : 0x20;
      return out;
    }
  }
  return null;
}

module.exports = { parse, toggle, cleanText };
