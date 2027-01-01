// Builds dist/ from the repository: copies text files as-is and decodes
// *.b64 assets (icons, avatar video chunks) back to their binary files.
// Binary assets are stored base64-encoded so the full site can live in Git.
//
// Two bundles are materialised as plain static scripts at build time so
// the pages never evaluate code from strings (CSP: no 'unsafe-eval'):
//   app-1.txt                 -> dist/app.js
//   spiel-klug/part-*.txt     -> dist/spiel-klug/spiel-klug.js
//     (base64 parts of one gzip stream, decompressed here)
// The raw .txt sources are not published. Content hashes are stamped
// into the referencing HTML (?v=<hash>) so JS/CSS can be cached long
// and immutably while every change gets a fresh URL.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const hashOf = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

/* api/ stays out of the static output: serverless source must never
   be downloadable as a static file; Vercel serves it as functions. */
const skipTop = new Set(['dist', 'scripts', 'node_modules', '.git', 'api']);
let copied = 0, decoded = 0, generated = 0;
const spielParts = [];
let appHash = '', styleHash = '';
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(root, full);
    if (rel.split('/').length === 1 && skipTop.has(name)) continue;
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (name === 'package.json' || name === 'vercel.json' || name === 'README.md') continue;
    if (rel === 'app-1.txt') {
      const code = readFileSync(full);
      writeFileSync(join(dist, 'app.js'), code);
      appHash = hashOf(code);
      generated++;
      continue;
    }
    const part = rel.match(/^spiel-klug\/part-(\d+)\.txt$/);
    if (part) {
      spielParts.push({ n: Number(part[1]), text: readFileSync(full, 'utf8') });
      continue;
    }
    if (rel === 'style.css') styleHash = hashOf(readFileSync(full));
    if (name.endsWith('.b64')) {
      const out = join(dist, rel.slice(0, -4));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.from(readFileSync(full, 'utf8'), 'base64'));
      decoded++;
    } else {
      const out = join(dist, rel);
      mkdirSync(dirname(out), { recursive: true });
      cpSync(full, out);
      copied++;
    }
  }
}
walk(root);

if (!appHash) throw new Error('build: app-1.txt not found');
if (!spielParts.length) throw new Error('build: spiel-klug/part-*.txt not found');
spielParts.sort((a, b) => a.n - b.n);
const spielCode = gunzipSync(
  Buffer.from(spielParts.map((p) => p.text.replace(/\s+/g, '')).join(''), 'base64'));
mkdirSync(join(dist, 'spiel-klug'), { recursive: true });
writeFileSync(join(dist, 'spiel-klug', 'spiel-klug.js'), spielCode);
generated++;
const spielHash = hashOf(spielCode);

/* Stamp content hashes into the pages that reference these assets. */
function stamp(rel, replacements) {
  const file = join(dist, rel);
  let html = readFileSync(file, 'utf8');
  for (const [token, value] of Object.entries(replacements)) {
    if (!html.includes(token)) throw new Error(`build: ${token} missing in ${rel}`);
    html = html.split(token).join(value);
  }
  if (html.includes('__APP_HASH__') || html.includes('__STYLE_HASH__') ||
      html.includes('__SPIEL_HASH__')) {
    throw new Error(`build: unstamped hash placeholder left in ${rel}`);
  }
  writeFileSync(file, html);
}
stamp('index.html', { __APP_HASH__: appHash, __STYLE_HASH__: styleHash });
stamp(join('spiel-klug', 'index.html'), { __SPIEL_HASH__: spielHash });

console.log(`build: ${copied} files copied, ${decoded} binary assets decoded, ` +
  `${generated} static scripts generated into dist/ ` +
  `(app.js ${appHash}, spiel-klug.js ${spielHash}, style.css ${styleHash})`);
