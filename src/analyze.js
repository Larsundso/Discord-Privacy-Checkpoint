import { createStats, WANTED } from './stats.js';
import { variants } from './gamename.js';

const EVENTS = /(^|\/)Activity\/[^/]+\/events-[^/]*\.json$/;
const CHANNEL = /(^|\/)Messages\/c?(\d+)\/channel\.json$/;
const MESSAGES = /(^|\/)Messages\/c?(\d+)\/messages\.json$/;
const INDEX = /(^|\/)Messages\/index\.json$/;
const USER = /(^|\/)Account\/user\.json$/;
const AVATAR = /(^|\/)Account\/avatar\.[a-z]+$/;
const GUILD = /(^|\/)Servers\/\d+\/guild\.json$/;
const PREFIX = '{"event_type":"';

/**
 * files: [{ path, size, text(): Promise<string>, blob(): Promise<Blob>, stream(): ReadableStream<string> }]
 * Works on zip entries and on an extracted folder alike.
 */
export async function analyze(files, { year, timeZone, gameNames }, onProgress = () => {}) {
  // gameNames: Set of normalised IGDB names; without it every detected app counts as a game
  const isGame = gameNames ? (name) => variants(name).some((v) => gameNames.has(v)) : undefined;
  const stats = createStats({ year, timeZone, isGame });
  const find = (re) => files.filter((f) => re.test(f.path));

  const user = find(USER)[0];
  if (!user) throw new Error('No Account/user.json found. Is this a Discord data package?');
  stats.user(JSON.parse(await user.text()));
  for (const f of find(INDEX)) stats.index(JSON.parse(await f.text()));
  for (const f of find(GUILD)) stats.guild(JSON.parse(await f.text()));

  const msgFiles = new Map(find(MESSAGES).map((f) => [f.path.match(MESSAGES)[2], f]));
  const chans = find(CHANNEL);
  for (let i = 0; i < chans.length; i++) {
    const id = chans[i].path.match(CHANNEL)[2];
    const m = msgFiles.get(id);
    if (!m) continue;
    stats.channel(JSON.parse(await chans[i].text()), JSON.parse(await m.text()));
    if (i % 200 === 0) onProgress({ phase: 'messages', done: i, total: chans.length });
  }

  const events = find(EVENTS);
  const total = events.reduce((s, f) => s + f.size, 0);
  let done = 0;
  for (const f of events) {
    await eachWantedLine(f.stream(), (line) => stats.event(JSON.parse(line)), (n) => {
      done += n;
      onProgress({ phase: 'events', done, total });
    });
  }
  const result = stats.finish();
  const avatar = find(AVATAR)[0];
  result.profile.avatar = avatar ? await avatar.blob() : null;
  return result;
}

// Only JSON.parse the few event types we use; the rest of the 17 GB is skipped by a prefix check.
async function eachWantedLine(stream, onLine, onBytes) {
  const reader = stream.getReader();
  let carry = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const buf = carry + value;
    let pos = 0;
    for (let nl = buf.indexOf('\n', pos); nl !== -1; nl = buf.indexOf('\n', pos)) {
      handle(buf, pos, nl, onLine);
      pos = nl + 1;
    }
    carry = buf.slice(pos);
    onBytes(value.length); // ponytail: counts UTF-16 chars as bytes, close enough for a progress bar
  }
  if (carry) handle(carry, 0, carry.length, onLine);
}

function handle(buf, start, end, onLine) {
  if (!buf.startsWith(PREFIX, start)) return;
  const typeEnd = buf.indexOf('"', start + PREFIX.length);
  const type = buf.slice(start + PREFIX.length, typeEnd);
  if (!WANTED.has(type)) return;
  onLine(buf.slice(start, end));
}
