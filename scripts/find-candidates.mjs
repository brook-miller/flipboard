// Searches Wikimedia Commons for freely licensed, high-resolution landscape photos of each
// place in places.json. Writes candidates.json plus small thumbnails to an output folder so
// they can be reviewed by eye before anything is downloaded at full size.
//   node scripts/find-candidates.mjs <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2];
if (!outDir) { console.error('usage: find-candidates.mjs <outDir>'); process.exit(1); }
fs.mkdirSync(path.join(outDir, 'thumbs'), { recursive: true });

const UA = 'flipboard-photo-fetch/1.0 (desktop wallpaper rotation; node fetch)';
const API = 'https://commons.wikimedia.org/w/api.php';
const PER_QUERY = Number(process.env.PER_QUERY || 5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function licenseOk(short) {
  const s = (short || '').toLowerCase();
  if (!s) return false;
  if (/nc|nd|fair|copyrighted/.test(s) && !/public domain|cc0/.test(s)) return false;
  return /^(cc0|public domain|pd|cc by|cc-by|cc by-sa|cc-by-sa|attribution|no restrictions)/.test(s);
}

async function api(params) {
  const u = new URL(API);
  for (const [k, v] of Object.entries({ format: 'json', formatversion: '2', ...params })) u.searchParams.set(k, v);
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA } });
    if (r.ok) return r.json();
    await sleep((Number(r.headers.get('retry-after')) || 5) * 1000 + 2000 * (attempt + 1));
  }
  throw new Error('api failed ' + u);
}

async function download(url, file) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (r.ok) { fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return true; }
    await sleep((Number(r.headers.get('retry-after')) || 5) * 1000 + 2000 * (attempt + 1));
  }
  return false;
}

// PLACES=<file> searches a different list; ID_START=<n> numbers new candidates from n so they
// can be merged into scripts/candidates.json without clashing ids.
const places = JSON.parse(fs.readFileSync(process.env.PLACES || path.join(here, 'places.json'), 'utf8'));
// Re-runs resume: queries already recorded in candidates.json (or the .done list) are skipped.
const outFile = path.join(outDir, 'candidates.json');
const doneFile = path.join(outDir, 'queries.done');
const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
const done = new Set(fs.existsSync(doneFile) ? fs.readFileSync(doneFile, 'utf8').split('\n').filter(Boolean) : out.map((c) => c.query));
const seen = new Set(out.map((c) => c.title));
let n = Math.max(Number(process.env.ID_START) || 0, out.length ? Math.max(...out.map((c) => Number(c.id))) + 1 : 0);

for (const kind of ['surf', 'mountain']) {
  for (const [caption, queries] of places[kind] || []) {
    for (const q of queries) {
      if (done.has(q)) continue;
      let data;
      try {
        data = await api({
          action: 'query', generator: 'search', gsrnamespace: '6', gsrlimit: '40',
          gsrsearch: `${q} filetype:bitmap filew:>2999`,
          prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '500',
        });
      } catch (e) { console.error('FAIL', q, e.message); continue; }
      const pages = (data.query?.pages || []).sort((a, b) => a.index - b.index);
      let taken = 0;
      for (const p of pages) {
        if (taken >= PER_QUERY) break;
        const ii = p.imageinfo?.[0];
        if (!ii || seen.has(p.title)) continue;
        if (ii.mime !== 'image/jpeg') continue;
        const ar = ii.width / ii.height;
        if (ii.width < 3000 || ar < 1.3 || ar > 2.5) continue;
        const m = ii.extmetadata || {};
        const lic = strip(m.LicenseShortName?.value);
        if (!licenseOk(lic)) continue;
        seen.add(p.title);
        const id = String(n++).padStart(3, '0');
        const ok = await download(ii.thumburl, path.join(outDir, 'thumbs', id + '.jpg'));
        if (!ok) continue;
        out.push({
          id, kind, caption, query: q, title: p.title, width: ii.width, height: ii.height,
          license: lic, licenseUrl: strip(m.LicenseUrl?.value),
          author: strip(m.Artist?.value).slice(0, 120), credit: strip(m.Credit?.value).slice(0, 120),
          desc: strip(m.ImageDescription?.value).slice(0, 200),
          page: ii.descriptionurl, original: ii.url,
        });
        taken++;
        await sleep(400);
      }
      console.log(kind, '|', q, '->', taken);
      fs.appendFileSync(doneFile, q + '\n');
      fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
      await sleep(1200);
    }
  }
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log('candidates:', out.length);
