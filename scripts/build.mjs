// Builds dist/ from the repository: copies text files as-is and decodes
// *.b64 assets (icons, avatar video chunks) back to their binary files.
// Binary assets are stored base64-encoded so the full site can live in Git.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

/* api/ stays out of the static output: serverless source must never
   be downloadable as a static file; Vercel serves it as functions. */
const skipTop = new Set(['dist', 'scripts', 'node_modules', '.git', 'api']);
let copied = 0, decoded = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(root, full);
    if (rel.split('/').length === 1 && skipTop.has(name)) continue;
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (name === 'package.json' || name === 'vercel.json' || name === 'README.md') continue;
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
console.log(`build: ${copied} files copied, ${decoded} binary assets decoded into dist/`);
