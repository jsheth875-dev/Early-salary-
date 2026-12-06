/* Writes dist/claude/version.json after "expo export": a new value for every website deploy.
   Open apps (phone app and website) check it when they come back to the screen and reload to the new screens. */
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'dist', 'claude', 'version.json');
const v = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || String(Date.now());
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ v: v.slice(0, 12), at: new Date().toISOString() }));
console.log('web version', v.slice(0, 12));
