# HafenCity U12

Complete club site: kids page, Spiel klug game (`spiel-klug/`), coach page
(`trainer-2e871dd2/`), service worker, manifests, icons and the push API
(`api/push.js`).

Binary assets (icons, avatar video chunks) are stored as `*.b64` base64 text
files. `node scripts/build.mjs` assembles the deployable site into `dist/`,
decoding them back to their original files. Vercel runs this build on every
push (see `vercel.json`), so pushing this repository always deploys the
complete site.

Push secrets (VAPID keys) live only in Vercel environment variables, never in
this repository.
