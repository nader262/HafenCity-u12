# HafenCity U12

Complete club site: kids page, Spiel klug game (`spiel-klug/`), coach page
(`trainer-team.html`), club management (`club-admin.html`), the owner's
private page (unlisted), service worker, manifests, icons and the APIs
(`api/store.js`, `api/push.js`). Each audience has its own link; permission
is always checked server-side by role + team, never by the link alone.

Binary assets (icons, avatar video chunks) are stored as `*.b64` base64 text
files. `node scripts/build.mjs` assembles the deployable site into `dist/`,
decoding them back to their original files. Vercel runs this build on every
push (see `vercel.json`), so pushing this repository always deploys the
complete site.

Push secrets (VAPID keys) live only in Vercel environment variables, never in
this repository.

## Languages (i18n)

`i18n/i18n.js` is the core; each language is one file next to it
(`de.js`, `ar.js`, `en.js`) with the same keys. Adding a language =
copy `de.js`, translate the values, and add ONE line to the `LOCALES`
registry in `i18n.js`. Switching is instant (no reload), RTL/LTR follows
the language, the choice is saved per user (device + account record),
numbers/dates use `Intl`, and a missing key falls back to German.
Free text (messages, notes, drill texts) is never machine-translated.
