// Downloads the photos chosen in scripts/picks.json (ids from a candidates.json produced by
// find-candidates.mjs) at up to 3840 px wide into the photo folder from your config
// (default ~/.flipboard/photos) and writes manifest.json there with captions and credits.
//   npm run photos                         (uses scripts/candidates.json)
//   node scripts/fetch-photos.mjs [candidatesDir]
// Safe to stop and re-run: photos already downloaded are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const paths = createRequire(import.meta.url)('../src/paths.js');
paths.ensureHome();
let photosSetting = 'photos';
try { photosSetting = JSON.parse(fs.readFileSync(paths.CONFIG, 'utf8').replace(/^\uFEFF/, '')).photosDir || 'photos'; } catch { /* default */ }
const photosDir = paths.resolve(photosSetting);
const candDir = process.argv[2] || here;
console.log('downloading into', photosDir);
const UA = 'flipboard-photo-fetch/1.0 (desktop wallpaper rotation; node fetch)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cands = new Map(JSON.parse(fs.readFileSync(path.join(candDir, 'candidates.json'), 'utf8')).map((c) => [c.id, c]));
// picks.json: { "<candidate id>": "optional caption override", ... }
const picks = JSON.parse(fs.readFileSync(path.join(here, 'picks.json'), 'utf8'));
const manifestFile = path.join(photosDir, 'manifest.json');
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { photos: [] };
const have = new Map(manifest.photos.map((p) => [p.source, p]));
fs.mkdirSync(photosDir, { recursive: true });

const HAVE_FF = (() => { try { execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
if (!HAVE_FF) console.log('(ffprobe not found: trusting Commons for image sizes; install ffmpeg for local checks)');
function probe(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' });
    const [w, h] = out.trim().split(',').map(Number);
    return { w, h };
  } catch { return null; }
}
async function download(url, file) {
  for (let attempt = 0; attempt < 6; attempt++) {
    let wait = 5000 * (attempt + 1);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90000) });
      if (r.ok) { fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return true; }
      if (r.status === 404 || r.status === 400) return false;
      const ra = Number(r.headers.get('retry-after')) || 0;
      wait = Math.min(120, Math.max(ra, 5 * (attempt + 1))) * 1000;
      console.error('  http', r.status, 'retry-after', ra, 'waiting', wait / 1000 + 's');
    } catch (e) { console.error('  fetch error', e.name); }
    await sleep(wait);
  }
  return false;
}
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dedupe = (s) => { const w = s.split(' '); return w.length > 1 && w.slice(0, -1).join('').toLowerCase() === w[w.length - 1].toLowerCase() ? w.slice(0, -1).join(' ') : s; };
const cleanAuthor = (s) => dedupe((s || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/^(photo(graph)?( taken)? by|by|user:)\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 60));

// Photos thumbed down on the board are never downloaded again.
let rejected = new Set();
try {
  const r = JSON.parse(fs.readFileSync(paths.RATINGS, 'utf8').replace(/^\uFEFF/, ''));
  rejected = new Set(Object.values(r.disliked || {}).map((x) => x.source).filter(Boolean));
} catch { /* no ratings yet */ }

let ok = 0, bad = 0, skipped = 0;
for (const [id, override] of Object.entries(picks)) {
  const c = cands.get(id);
  if (!c) { console.error('unknown id', id); bad++; continue; }
  if (rejected.has(c.page)) { skipped++; continue; }
  const caption = override || c.caption;
  if (have.has(c.page) && fs.existsSync(path.join(photosDir, have.get(c.page).file))) { have.get(c.page).caption = caption; ok++; continue; }
  const file = `${c.kind}-${slug(caption)}-${id}.jpg`;
  const dest = path.join(photosDir, file);
  const original = c.original.split('?')[0];
  const name = original.split('/').pop();
  const thumb = original.replace('/commons/', '/commons/thumb/') + '/3840px-' + name;
  let got = await download(thumb, dest);   // the 3840px step also serves images narrower than that
  if (!got) got = await download(original, dest);
  let dim = got && (HAVE_FF ? probe(dest) : { w: Math.min(3840, c.width), h: Math.round(c.height * Math.min(3840, c.width) / c.width) });
  if (dim && dim.w > 3840) {            // fell back to the original: scale it down locally
    const tmp = dest + '.tmp.jpg';
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', dest, '-vf', 'scale=3840:-2:flags=lanczos', '-q:v', '2', tmp]);
      fs.renameSync(tmp, dest);
      dim = probe(dest);
    } catch (e) { console.error('scale failed', id, e.message); }
  }
  if (!dim || dim.w < 2560 || dim.w / dim.h < 1.25) {
    console.error('REJECT', id, c.title, dim);
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
    bad++; continue;
  }
  const entry = {
    file, kind: c.kind, caption, author: cleanAuthor(c.author) || 'Unknown', license: c.license,
    licenseUrl: c.licenseUrl, source: c.page, title: c.title.replace(/^File:/, ''),
    width: dim.w, height: dim.h, originalWidth: c.width, originalHeight: c.height,
  };
  manifest.photos = manifest.photos.filter((p) => p.source !== c.page);
  manifest.photos.push(entry);
  have.set(c.page, entry);
  manifest.photos.sort((a, b) => a.file.localeCompare(b.file));
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
  console.log('ok', file, `${dim.w}x${dim.h}`, (fs.statSync(dest).size / 1e6).toFixed(1) + 'MB');
  ok++;
  await sleep(2500);
}
manifest.note = 'Photos from Wikimedia Commons. Each entry lists author, license and source page; CC BY / CC BY-SA images require attribution, which the app shows on screen.';
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1));
console.log(`done: ${ok} ok, ${bad} rejected, ${skipped} skipped (thumbed down), manifest has ${manifest.photos.length}`);
