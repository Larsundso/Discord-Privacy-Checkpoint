// Downloads every IGDB game name once and writes public/igdb-games.txt (normalised, one per line).
// The site ships that file; browsers match detected apps against it locally, so nothing is sent anywhere.
// Run: node --env-file=.env.local scripts/igdb-snapshot.mjs   (needs IGDB_CLIENT_ID / IGDB_CLIENT_SECRET)
import fs from 'node:fs';
import { normalize } from '../src/gamename.js';

const { IGDB_CLIENT_ID: id, IGDB_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) throw new Error('IGDB_CLIENT_ID and IGDB_CLIENT_SECRET must be set (.env.local)');

const tok = await fetch('https://id.twitch.tv/oauth2/token', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }),
}).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`token: HTTP ${r.status}`))));

async function page(lastId) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: { 'Client-ID': id, Authorization: `Bearer ${tok.access_token}`, Accept: 'application/json' },
      body: `fields name,alternative_names.name; where id > ${lastId}; sort id asc; limit 500;`,
    });
    if (r.ok) return r.json();
    if (attempt >= 5 || (r.status !== 429 && r.status < 500)) throw new Error(`games: HTTP ${r.status} ${await r.text()}`);
    await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
  }
}

const names = new Set();
let lastId = 0;
for (;;) {
  const t0 = Date.now();
  const rows = await page(lastId);
  if (!rows.length) break;
  for (const g of rows) {
    for (const n of [g.name, ...(g.alternative_names ?? []).map((a) => a.name)]) if (n) names.add(normalize(n));
  }
  lastId = rows.at(-1).id;
  process.stderr.write(`\r${names.size} names, last id ${lastId}   `);
  await new Promise((res) => setTimeout(res, Math.max(0, 260 - (Date.now() - t0)))); // stay under 4 req/s
}
names.delete('');
fs.writeFileSync('public/igdb-games.txt', [...names].sort().join('\n') + '\n');
console.error(`\nwrote ${names.size} names`);
