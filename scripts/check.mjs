// Self-check for the stats logic, then (optionally) a full run on an extracted package:
//   node scripts/check.mjs                 -> fixture asserts only
//   node scripts/check.mjs ./package 2026  -> also prints the real recap
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from "node:stream";
import { createStats } from '../src/stats.js';
import { analyze } from '../src/analyze.js';

const s = createStats({ year: 2026, timeZone: 'UTC' });
s.user({ id: 'me', username: 'me_', global_name: 'Me', relationships: [{ id: 'bob', user: { global_name: 'Bob' } }] });
s.index({ c1: 'Direct Message with bob_' });
const ev = (id, extra) => ({ event_id: id, timestamp: '"2026-03-01T10:30:00Z"', ...extra });
s.event(ev('a', { event_type: 'leave_voice_channel', duration: '3600000', guild_id: 'g1', channel_id: 'v1', channel_type: '2' }));
s.event(ev('a', { event_type: 'leave_voice_channel', duration: '3600000', guild_id: 'g1', channel_id: 'v1', channel_type: '2' })); // duplicate
s.event(ev('b', { event_type: 'leave_voice_channel', duration: '1800000', channel_id: 'c1', channel_type: '1' })); // DM call, overlaps
s.event(ev('h1', { event_type: 'client_heartbeat', client_heartbeat_current_game_name: 'Chess' }));
s.event({ ...ev('h2', { event_type: 'client_heartbeat', client_heartbeat_current_game_name: 'Chess' }), timestamp: '"2026-03-02T10:30:00Z"' });
s.event({ ...ev('old', { event_type: 'client_heartbeat', client_heartbeat_current_game_name: 'Go' }), timestamp: '"2025-03-02T10:30:00Z"' });
s.guild({ id: 'g1', name: 'Guild One' });
s.channel({ id: 'c1', type: 'DM', recipients: ['me', 'bob'] }, [
  { Timestamp: '2026-01-01 00:00:01', Contents: 'hi 👍🏽 👍🏽 <:cat:123> <a:wave:456>' },
  { Timestamp: '2025-12-31 23:59:59', Contents: 'last year' },
]);
s.channel({ id: 't1', type: 'GUILD_TEXT', guild: { id: 'g1', name: 'Guild One' } }, [{ Timestamp: '2026-05-05 12:00:00', Contents: 'two words' }]);
const r = s.finish();
assert.equal(r.messages, 2);
assert.equal(r.words, 7);
assert.equal(r.voiceMinutes, 60); // duplicate dropped, overlapping DM call merged
assert.equal(r.peakHour, 9);
assert.deepEqual(r.servers[0], { id: 'g1', name: 'Guild One', messages: 1, voiceMinutes: 60 });
assert.deepEqual(r.emoji[0], { name: '👍🏽', count: 2 });
assert.deepEqual(r.emoji[1], { name: ':cat:', id: '123', count: 1 });
assert.deepEqual(r.emoji[2], { name: ':wave:', id: '456', animated: true, count: 1 });
assert.equal((await import('../src/share.js')).emojiUrl(r.emoji[2]).includes('/456.gif?'), true);
assert.deepEqual(r.games, [{ name: 'Chess', hours: 0.5 }]);
assert.equal(r.gameDays, 2);
assert.equal(r.activeDays, 4); // 03-01, 03-02 (events), 01-01, 05-05 (messages); 2025 excluded
assert.equal(r.emojiTotal, 4);
assert.deepEqual(r.profile, { username: 'me_', globalName: 'Me' });
assert.deepEqual(r.people, [{ name: 'bob_', dms: 1, callHours: 0.5 }]);
// IGDB filter: only names in the game list count, with Discord's "(VR)" / "Demo" extras ignored
{
  const { variants } = await import('../src/gamename.js');
  const games = new Set(['chess', 'garden of the sea']);
  const isGame = (n) => variants(n).some((v) => games.has(v));
  const g = createStats({ year: 2026, timeZone: 'UTC', isGame });
  g.user({ id: 'me' });
  const hb = (id, name, day) => g.event({ event_id: id, event_type: 'client_heartbeat', client_heartbeat_current_game_name: name, timestamp: `"2026-03-0${day}T10:30:00Z"` });
  hb('g1', 'Chess™', 1); hb('g2', 'Garden of the Sea (VR)', 2); hb('g3', 'VRCFaceTracking', 3);
  const gr = g.finish();
  assert.deepEqual(gr.games.map((x) => x.name).sort(), ['Chess™', 'Garden of the Sea (VR)']);
  assert.equal(gr.gameDays, 2);
  assert.equal(gr.activeDays, 3); // a tool heartbeat still proves you were on Discord
}
console.log('fixture checks passed');

const [dir, year = '2026'] = process.argv.slice(2);
if (dir) {
  const files = dir.endsWith('.zip') ? await zipFiles(dir) : fs.readdirSync(dir, { recursive: true }).map((rel) => path.join(dir, rel))
    .filter((p) => fs.statSync(p).isFile())
    .map((p) => ({
      path: path.relative(dir, p).replaceAll('\\', '/'),
      size: fs.statSync(p).size,
      text: () => fs.promises.readFile(p, 'utf8'),
      blob: () => fs.openAsBlob(p),
      stream: () => Readable.toWeb(fs.createReadStream(p, { encoding: "utf8", highWaterMark: 1 << 22 })),
    }));
  const t0 = Date.now();
  let last = 0;
  const list = 'public/igdb-games.txt';
  const gameNames = fs.existsSync(list) ? new Set(fs.readFileSync(list, 'utf8').split('\n')) : undefined;
  const res = await analyze(files, { year: +year, timeZone: 'Europe/Berlin', gameNames }, (p) => {
    if (Date.now() - last > 5000) { last = Date.now(); console.error(p.phase, Math.round((100 * p.done) / p.total) + '%'); }
  });
  res.profile.avatar = res.profile.avatar ? `${res.profile.avatar.size} byte blob` : null;
  console.log(JSON.stringify(res, null, 1));
  console.error(`took ${Math.round((Date.now() - t0) / 1000)} s`);
}


// Same zip path as the browser worker, so the check exercises zip.js too.
async function zipFiles(file) {
  const { ZipReader, BlobReader, BlobWriter, TextWriter, configure } = await import('@zip.js/zip.js');
  configure({ useWebWorkers: false });
  const entries = await new ZipReader(new BlobReader(await fs.openAsBlob(file))).getEntries();
  return entries.filter((e) => !e.directory).map((e) => ({
    path: e.filename,
    size: e.uncompressedSize,
    text: () => e.getData(new TextWriter()),
    blob: () => e.getData(new BlobWriter()),
    stream() {
      const pipe = new TransformStream();
      e.getData(pipe.writable).catch(() => {});
      return pipe.readable.pipeThrough(new TextDecoderStream());
    },
  }));
}
