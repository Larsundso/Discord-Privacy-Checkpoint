import { createMusic } from './music.js';
import { drawShare, toPng, emojiUrl, PX, initial, serverName } from './share.js';

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const music = createMusic();
const thisYear = new Date().getFullYear();
const REPO = 'https://github.com/Larsundso/Discord-Privacy-Checkpoint';

for (let y = thisYear; y >= 2015; y--) $('year').append(new Option(y, y));

$('zip').addEventListener('change', (e) => e.target.files[0] && run({ zip: e.target.files[0] }));
$('folder').addEventListener('change', (e) => {
  const files = [...e.target.files].map((file) => ({ path: file.webkitRelativePath, file }));
  if (files.length) run({ files });
});
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer.files[0];
  if (file) run({ zip: file });
});

function run(input) {
  $('error').hidden = true;
  $('progress').hidden = false;
  status('Getting started…', 0);
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.progress) {
      const { phase, done, total } = data.progress;
      const pct = total ? done / total : 0;
      status(phase === 'messages' ? 'Counting your messages…' : `Counting voice time and games… ${Math.floor(pct * 100)}%`,
        phase === 'messages' ? pct * 0.1 : 0.1 + pct * 0.9);
    } else if (data.error) {
      worker.terminate();
      $('progress').hidden = true;
      $('error').textContent = data.error;
      $('error').hidden = false;
    } else if (data.result) {
      worker.terminate();
      show(data.result);
    }
  };
  worker.postMessage({ ...input, opts: { year: +$('year').value, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
}

function status(text, frac) {
  $('status').textContent = text;
  $('bar').style.setProperty('width', `${Math.round(frac * 100)}%`);
}

// ---------- the recap ----------

const hourLabel = (h) => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(new Date(2000, 0, 1, h));
const hrs = (minutes) => nf.format(Math.round(minutes / 60));
const count = (n) => `<b class="num" data-to="${n}">0</b>`;
// hero number for the card panel; the length class lets CSS size it to fit
const big = (n) => `<b class="num big l${nf.format(n).length}" data-to="${n}">0</b>`;
const none = '<p class="none">Nothing logged this year.</p>';
const rank = (items, row, cls = '') => (items.length ? `<ol class="rank ${cls}">${items.map((x) => `<li>${row(x)}</li>`).join('')}</ol>` : none);

// 3x5 pixel digits (PX), drawn as a grid of squares in CSS
const pixels = (n, cls = '') => `<span class="px ${cls}" aria-hidden="true">${[...String(n)].map((d) =>
  `<span>${[...(PX[d] ?? '')].map((on) => `<i${+on ? ' class="on"' : ''}></i>`).join('')}</span>`).join('')}</span>`;

// a custom emoji's picture, straight from Discord's CDN, asked for without cookies (crossorigin) or referrer;
// show() swaps in the offline rendering if it fails to load
const emote = (e, px) => `<img class="emote" src="${esc(emojiUrl(e))}" alt="${esc(e.name)}" title="${esc(e.name)}" width="${px}" height="${px}" loading="lazy" referrerpolicy="no-referrer" crossorigin="anonymous">`;

// each card: hero + label go on the trading card panel, copy sits beside it
// remoteEmoji: the start page toggle; off means custom emoji stay text and nothing is requested
function cards(r, remoteEmoji) {
  const peak = r.peakHour;
  const vibe = peak >= 22 || peak < 4 ? 'Night owl' : peak < 11 ? 'Early riser' : peak < 17 ? 'Daytime regular' : 'Evening hangout';
  const maxH = Math.max(...r.voiceHours, 1);
  const [server] = r.servers;
  const [emoji] = r.emoji;
  const [person] = r.people;
  return [
    {
      label: `Series ${r.year}`,
      hero: pixels(r.year, 'xl'),
      copy: `
      <p class="kicker">Lookback ${r.year}</p>
      <h2>Your year on Discord, card by card.</h2>
      <p>Built from your own data package.</p>
      <button class="btn" data-music><i class="note"></i>Start with sound</button>
      <p class="fine keys">Arrow keys or space flip the cards.</p>`,
    },
    {
      label: 'Messages sent',
      hero: big(r.messages),
      copy: `
      <p class="kicker">You talked a lot</p>
      <h2>${count(r.words)} words typed</h2>
      <p>That's about ${nf.format(Math.round(r.words / 250))} pages of a paperback.</p>`,
    },
    {
      label: 'Minutes in voice',
      hero: big(r.voiceMinutes),
      copy: `
      <p class="kicker">Time in voice</p>
      <h2>${count(Math.round(r.voiceMinutes / 60))} hours in voice</h2>
      <p>Or ${nf.format(Math.round(r.voiceMinutes / 1440))} full days with your mic somewhere nearby.</p>`,
    },
    {
      label: 'Voice minutes by hour',
      hero: `
      <div class="chart">
        <p class="peak-at"><b>${hourLabel(peak)}</b><span>peak hour</span></p>
        <div class="hours" role="img" aria-label="Voice minutes by hour of day, peak at ${hourLabel(peak)}">
          ${r.voiceHours.map((m, h) => `<i data-h="${m / maxH}" class="${h === peak ? 'peak' : ''}"></i>`).join('')}
        </div>
        <div class="axis" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div>
      </div>`,
      copy: `
      <p class="kicker">Your voice hour</p>
      <h2>${vibe}</h2>
      <p>You were in voice most around <b>${hourLabel(peak)}</b>.</p>`,
    },
    {
      label: 'Top servers',
      hero: rank(r.servers, (s) => `<strong>${esc(serverName(s))}</strong>
        <span>${nf.format(s.messages)} messages · ${hrs(s.voiceMinutes)} h voice</span>`, 'stack'),
      copy: `
      <p class="kicker">Your places</p>
      <h2>Where you hung out</h2>
      <p>${server ? `Your number one took ${nf.format(server.messages)} messages and ${hrs(server.voiceMinutes)} hours in voice.` : 'No server activity this year.'}</p>`,
    },
    {
      label: 'Most used emoji',
      hero: emoji ? `
      <figure class="face">
        ${emoji.id ? `<b class="initial" aria-hidden="true">${remoteEmoji ? emote(emoji, 128) : esc(initial(emoji.name))}</b>` : `<b class="glyph">${esc(emoji.name)}</b>`}
        <figcaption>${emoji.id ? `<code>${esc(emoji.name)}</code>` : ''}<span>${nf.format(emoji.count)}× this year</span></figcaption>
      </figure>` : none,
      copy: `
      <p class="kicker">Said it with emoji</p>
      <h2>Your top emoji</h2>
      ${rank(r.emoji, (e) => `<strong>${e.id ? (remoteEmoji ? emote(e, 32) : `<code>${esc(e.name)}</code>`) : `<span class="glyph">${esc(e.name)}</span>`}</strong>
        <span>${nf.format(e.count)}×</span>`, 'emoji')}`,
    },
    {
      label: 'Games and apps detected',
      hero: big(r.gamesPlayed),
      copy: `
      <p class="kicker">Game on</p>
      <h2>Most played</h2>
      ${rank(r.games, (g) => `<strong>${esc(g.name)}</strong><span>${nf.format(Math.round(g.hours))} h</span>`)}
      <p class="fine">Counted while Discord was open on your computer.</p>`,
    },
    {
      label: 'Days you played something',
      hero: big(r.gameDays),
      copy: `
      <p class="kicker">Streak energy</p>
      <h2>${r.gameDays >= 300 ? 'Barely a day off all year.' : r.gameDays >= 150 ? 'More days than not.' : 'You picked your moments.'}</h2>
      <p>A game or app was running on ${nf.format(r.gameDays)} days of ${r.year}.</p>`,
    },
    {
      label: 'Most DMs sent',
      hero: person ? `
      <figure class="face">
        <b class="initial" aria-hidden="true">${esc(initial(person.name))}</b>
        <figcaption><strong>${esc(person.name)}</strong><span>${nf.format(person.dms)} DMs</span></figcaption>
      </figure>` : none,
      copy: `
      <p class="kicker">Your people</p>
      <h2>The ones you kept close</h2>
      ${rank(r.people, (p) => `<strong>${esc(p.name)}</strong>
        <span>${nf.format(p.dms)} DMs · ${nf.format(Math.round(p.callHours))} h in calls</span>`, 'stack')}
      <p class="fine">Ranked by DMs you sent. Call hours cover DM and group calls only, because server voice doesn't record who else was there.</p>`,
    },
    {
      share: true, // no panel: the share image takes its place and is drawn in show()
      copy: `
      <p class="kicker">That was ${r.year}</p>
      <h2>That's a wrap.</h2>
      <p>The image goes wherever you paste it, and nowhere else.</p>
      <div class="row">
        <button class="btn solid" data-copy>Copy image</button>
        <button class="btn" data-save>Download PNG</button>
        <button class="btn" data-restart>Watch again</button>
      </div>
      <p class="fine said" role="status" aria-live="polite"></p>
      <a class="src" href="${REPO}" target="_blank" rel="noopener noreferrer">View source</a>`,
    },
  ];
}

function show(r) {
  const remoteEmoji = $('emoji').checked; // read now: the start page is about to be replaced
  const list = cards(r, remoteEmoji);
  const app = $('app');
  const no = (i) => String(i).padStart(2, '0');
  app.innerHTML = `
    <div class="story" tabindex="-1">
      <button class="icon mute" aria-label="Toggle music"><i class="note"></i></button>
      ${list.map((c, i) => `
      <article class="card${c.share ? ' share' : ''}" aria-hidden="true">
        ${c.share ? `<canvas class="shot" role="img" aria-label="Your ${r.year} recap as a shareable image"></canvas>` : `
        <div class="panel">
          <header><span>No. ${no(i + 1)}/${no(list.length)}</span>${pixels(r.year)}</header>
          <div class="hero">${c.hero}</div>
          <footer><span>${c.label}</span></footer>
        </div>`}
        <div class="copy">${c.copy}</div>
      </article>`).join('')}
      <div class="segments" aria-hidden="true">${list.map(() => '<i></i>').join('')}</div>
      <button class="icon nav prev" aria-label="Previous"></button>
      <button class="icon nav next" aria-label="Next"></button>
    </div>`;
  app.querySelectorAll('.hours i').forEach((el) => el.style.setProperty('--h', el.dataset.h));
  const story = app.querySelector('.story');
  // error events do not bubble, so catch them on the way down
  story.addEventListener('error', ({ target }) => {
    if (!target.matches?.('.emote')) return;
    target.replaceWith(target.closest('.initial') ? initial(target.alt) : Object.assign(document.createElement('code'), { textContent: target.alt }));
  }, true);
  const segs = [...story.querySelectorAll('.segments i')];
  const all = [...story.querySelectorAll('.card')];
  let at = -1;

  const go = (i) => {
    i = Math.max(0, Math.min(all.length - 1, i));
    if (i === at) return;
    all[at]?.classList.remove('on');
    all[at]?.setAttribute('aria-hidden', 'true');
    at = i;
    all[at].classList.add('on');
    all[at].removeAttribute('aria-hidden');
    segs.forEach((s, j) => { s.className = j < at ? 'done' : j === at ? 'now' : ''; });
    all[at].querySelectorAll('.num').forEach(countUp);
  };

  const toggleMusic = () => {
    if (music.playing) music.stop(); else music.start();
    story.classList.toggle('playing', music.playing);
  };
  story.querySelector('.prev').onclick = () => go(at - 1);
  story.querySelector('.next').onclick = () => go(at + 1);
  story.querySelector('.mute').onclick = toggleMusic;
  story.querySelector('[data-music]').onclick = () => { if (!music.playing) toggleMusic(); go(1); };
  story.querySelector('[data-restart]').onclick = () => go(0);

  const said = story.querySelector('.said');
  const say = (text, bad = false) => { said.textContent = text; said.classList.toggle('bad', bad); };
  const drawn = drawShare(story.querySelector('.shot'), r, { remoteEmoji });
  drawn.catch(() => say('The share image could not be drawn in this browser.', true));
  const png = () => drawn.then(toPng);
  story.querySelector('[data-copy]').onclick = () => {
    const failed = () => say('Copying images is blocked here. Use Download PNG.', true);
    // the write starts inside the click and is handed the promise, which is the only form Safari accepts
    try {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })])
        .then(() => say('Copied. Paste it into any chat.'), failed);
    } catch { failed(); } // no clipboard API at all: an insecure origin or an older browser
  };
  story.querySelector('[data-save]').onclick = () => png().then((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lookback-${r.year}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); // long after the download has its own copy
    say(`Saved as ${a.download}.`);
  }, () => say('The image could not be saved.', true));
  document.addEventListener('keydown', (e) => {
    if (e.key === ' ' && e.target.closest?.('.copy')) return; // space on a focused card button or link presses it
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(at + 1); }
    if (e.key === 'ArrowLeft') go(at - 1);
  });
  go(0);
  story.focus();
}

function countUp(el) {
  const to = +el.dataset.to;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = nf.format(to); return; }
  const t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / 1400);
    el.textContent = nf.format(Math.round(to * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
