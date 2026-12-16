// The share image: a 1200x630 stat sheet drawn with the 2D canvas API.
// System fonts only and no bundled assets. Colours and font stacks are read from the custom properties in
// style.css, so the image cannot drift from the page. The one request it can make is for the top custom
// emoji's picture, and only when the caller passes remoteEmoji.

// 3x5 pixel digits; main.js draws the same map as a grid of squares in CSS
export const PX = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
  '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
export const serverName = (s) => (s.name.startsWith('Server ') ? 'A server you left' : s.name);
export const initial = (s) => [...String(s).replace(/[^\p{L}\p{N}]/gu, '')][0] ?? '?';

const W = 1200, H = 630, SCALE = 2; // logical px; the backing store is 2x so the PNG stays crisp when opened
const FOOT = 566; // top of the caption strip
const JAB = 'EVEN WITH DISCORD PRIVACY TURNED ON';
const nf = new Intl.NumberFormat();

// Discord's CDN is the only host this app ever contacts, and only while the start page toggle is on
// animated emoji are served as GIF; the canvas draws its first frame, the cards play it
export const emojiUrl = (e) => `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'webp'}?size=128`;

// where this copy of the app lives, shown without the scheme; empty when opened from a file
const appLink = () => (location.protocol.startsWith('http')
  ? (location.host + location.pathname).replace(/index\.html$/, '').replace(/\/$/, '') : '');

export const toPng = (canvas) => new Promise((ok, fail) =>
  canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('PNG export failed'))), 'image/png'));

export async function drawShare(canvas, r, { link = appLink(), remoteEmoji = false } = {}) {
  await document.fonts.ready;
  const root = getComputedStyle(document.documentElement);
  const [bg, ink, dim, line, lime, mono, display] = ['--bg', '--ink', '--dim', '--line', '--accent', '--mono', '--display']
    .map((name) => root.getPropertyValue(name).trim());
  const text = root.fontFamily;
  let avatar = null;
  try { if (r.profile.avatar) avatar = await createImageBitmap(r.profile.avatar); } catch { /* undecodable: the initial tile stands in */ }
  const [emoji] = r.emoji;
  let picture = null;
  if (remoteEmoji && emoji?.id) {
    // a CORS fetch without credentials keeps the canvas origin-clean, so it can still be copied and saved
    try {
      const res = await fetch(emojiUrl(emoji), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(4000) });
      if (res.ok) picture = await createImageBitmap(await res.blob());
    } catch { /* offline, blocked, slow or undecodable: the :name: text stands in */ }
  }

  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const c = canvas.getContext('2d');
  c.scale(SCALE, SCALE);
  c.imageSmoothingQuality = 'high';

  // ---------- type ----------
  const width = (s) => c.measureText(s).width;
  const set = (size, family, weight, track = 0) => {
    c.font = `${weight} ${size}px ${family}`;
    c.letterSpacing = `${size * track}px`; // ignored where canvas has no letterSpacing; the text just sits tighter
  };
  // Impact ships a single weight and canvas would smear a fake bold over it; the fallback faces need their heaviest cut
  set(40, 'monospace', 400);
  const plain = width('mmmmlli');
  set(40, 'Impact, monospace', 400);
  const heavy = width('mmmmlli') === plain ? 900 : 400;
  const big = (size) => set(size, display, heavy);
  const label = (size) => set(size, mono, 700, 0.14);
  const name = (size) => set(size, text, 700);
  const code = (size) => set(size, mono, 700);
  const glyph = (size) => name(size * 1.3); // a lone emoji reads small at text size
  // shrink the face from `size` down to `min` px until `s` fits `max` px, then cut with an ellipsis if it still does not
  const fit = (s, max, face, size, min) => {
    face(size);
    if (width(s) > max) face(Math.max(min, Math.floor(size * max / width(s))));
    for (const cut = [...s]; width(s) > max && cut.length > 1;) {
      cut.pop();
      s = `${cut.join('').trimEnd()}…`;
    }
    return s;
  };
  const pixels = (n, x, y, u) => [...String(n)].forEach((d, i) => [...(PX[d] ?? '')].forEach((on, j) => {
    if (+on) c.fillRect(x + i * u * 4.2 + (j % 3) * u, y + Math.floor(j / 3) * u, u + 0.3, u + 0.3); // overlap hides seams
  }));
  const pixelsWidth = (n, u) => String(n).length * u * 4.2 - u * 1.2;
  // round dots on a square grid; `tone(x, y)` in 0..1 sets each dot's area, as in a print screen
  const dots = (x0, y0, x1, y1, step, radius, tone = () => 1) => {
    c.beginPath();
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const t = Math.min(1, tone(x, y));
        if (t <= 0.02) continue;
        const rr = radius * Math.sqrt(t);
        c.moveTo(x + rr, y);
        c.arc(x, y, rr, 0, Math.PI * 2);
      }
    }
    c.fill();
  };

  // ---------- stage: fine dot grid, heavier halftone bleeding in from two corners ----------
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  c.fillStyle = ink;
  c.globalAlpha = 0.1;
  dots(7, 7, W, FOOT, 14, 1);
  const corner = (cx, cy, rx, ry) => (x, y) => 1 - Math.hypot((x - cx) / rx, (y - cy) / ry) / 0.75;
  const low = corner(0, FOOT, 0.6 * W, 0.7 * H);
  const high = corner(W, 0, 0.42 * W, 0.5 * H);
  const stage = (x, y) => Math.max(low(x, y), high(x, y));
  c.fillStyle = lime;
  c.globalAlpha = 0.3;
  dots(7, 7, W, FOOT, 14, 2.4, stage);
  dots(14, 14, W, FOOT - 7, 14, 2.4, stage);
  c.globalAlpha = 1;

  // ---------- the profile card ----------
  const p = r.profile;
  const shown = p.globalName || p.username || 'You';
  const cw = 340, ch = 476;
  c.save();
  c.translate(64 + cw / 2, 46 + ch / 2);
  c.rotate(-2 * Math.PI / 180);
  c.translate(-cw / 2, -ch / 2);
  c.fillStyle = lime;
  c.fillRect(14, 14, cw, ch); // hard offset shadow, hollowed out to an outline
  c.fillStyle = bg;
  c.fillRect(16, 16, cw - 4, ch - 4);
  c.fillStyle = lime;
  c.fillRect(0, 0, cw, ch);
  c.fillStyle = bg;
  c.globalAlpha = 0.26;
  const fade = (x, y) => (((x - cw / 2) * 0.42 + (y - ch / 2) * 0.91) / 575 + 0.25) / 0.85; // toward the bottom right
  dots(5, 5, cw, ch - 2, 10, 1.7, fade);
  dots(10, 10, cw, ch - 2, 10, 1.7, fade);
  c.globalAlpha = 1;

  // header strip: the handle exactly as typed, and the edition, since every recap is a one-off
  label(12);
  c.textAlign = 'right';
  c.fillText('NO. 01/01', cw - 17 + 12 * 0.14, 27);
  c.textAlign = 'left';
  c.fillText(fit(`@${p.username ?? ''}`, cw - 34 - width('NO. 01/01') - 10, (size) => set(size, mono, 700, 0.06), 13, 9), 17, 27);
  c.fillRect(0, 41, cw, 2);

  // avatar tile
  const ts = 276, tx = (cw - ts) / 2, ty = 87;
  c.globalAlpha = 0.25;
  c.fillRect(tx + 9, ty + 9, ts, ts);
  c.globalAlpha = 1;
  c.fillRect(tx, ty, ts, ts);
  if (avatar) {
    const s = Math.min(avatar.width, avatar.height); // centre crop to a square
    c.drawImage(avatar, (avatar.width - s) / 2, (avatar.height - s) / 2, s, s, tx + 6, ty + 6, ts - 12, ts - 12);
    avatar.close();
  } else {
    const letter = initial(shown).toUpperCase();
    c.fillStyle = lime;
    c.textAlign = 'center';
    big(210);
    const m = c.measureText(letter);
    c.fillText(letter, cw / 2, ty + ts / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    c.textAlign = 'left';
    c.fillStyle = bg;
  }

  // footer strip: the name, and a barcode
  const unit = cw / 100, code0 = cw - 17 - unit * 16.6;
  c.fillRect(0, ch - 70, cw, 2);
  c.fillText(fit(shown.toUpperCase(), code0 - 17 - 14, big, 38, 22), 17, ch - 20);
  for (let k = 0; k < 4; k++) {
    for (const [at, wide] of [[0, 1], [1.6, 0.4], [3.2, 1.4]].slice(0, k < 3 ? 3 : 1)) {
      c.fillRect(code0 + (k * 5.2 + at) * unit, ch - 44, wide * unit, 24);
    }
  }
  c.restore();

  // ---------- the stat sheet ----------
  const x0 = 470, x1 = W - 44;
  c.fillStyle = lime;
  label(13);
  const kicker = 'MY YEAR ON DISCORD';
  c.fillText(kicker, x0 + 11, 66);
  c.strokeStyle = lime;
  c.lineWidth = 1.5;
  c.strokeRect(x0 + 0.75, 46.75, width(kicker) + 22 - 13 * 0.14 - 1.5, 28.5);
  pixels(r.year, x1 - pixelsWidth(r.year, 6), 46, 6);

  // two hero numbers share one size, as large as the row allows, and stand on one baseline whatever that size is
  const heroes = [[nf.format(r.messages), 'MESSAGES'], [nf.format(Math.round(r.voiceMinutes / 60)), 'HOURS IN VOICE']];
  const gap = 56;
  big(100);
  const size = Math.min(124, Math.floor(100 * (x1 - x0 - gap) / (width(heroes[0][0]) + width(heroes[1][0]))));
  let hx = x0;
  for (const [value, what] of heroes) {
    big(size);
    c.fillStyle = lime;
    c.fillText(value, hx, 202);
    const w = width(value);
    label(16);
    c.fillStyle = dim;
    c.fillText(what, hx, 231);
    hx += Math.max(w, width(what)) + gap;
  }

  // three rows: a count on the left, what led it on the right
  const [server] = r.servers;
  const [game] = r.games;
  const rows = [
    [r.activeDays, 'DAYS ON DISCORD', server ? serverName(server) : 'None', 'TOP SERVER', name],
    [r.emojiTotal, 'EMOJIS USED', emoji?.name ?? 'None', emoji ? `TOP EMOJI · ${nf.format(emoji.count)}×` : 'TOP EMOJI', emoji?.id ? code : emoji ? glyph : name, picture],
    [r.gameDays, 'DAYS PLAYING', game?.name ?? 'None', game ? `TOP GAME · ${nf.format(Math.round(game.hours))} H` : 'TOP GAME', name],
  ];
  rows.forEach(([n, what, value, title, face, image], i) => {
    const top = 252 + i * 98;
    c.fillStyle = line;
    c.fillRect(x0, top, x1 - x0, 2);
    c.fillStyle = lime;
    c.fillText(fit(nf.format(n), 170, big, 54, 30), x0, top + 59);
    let vx = x0 + 200;
    if (image) { // fitted into a 46px box on the text line, the name follows it
      const k = 46 / Math.max(image.width, image.height);
      c.drawImage(image, vx, top + 42 - image.height * k / 2, image.width * k, image.height * k);
      vx += image.width * k + 14;
      image.close();
    }
    c.fillStyle = ink;
    c.fillText(fit(value, x1 - vx, face, 32, 22), vx, top + 59);
    c.fillStyle = dim;
    label(13);
    c.fillText(what, x0, top + 83);
    c.fillText(title, x0 + 200, top + 83);
  });

  // ---------- footer: the mark, and where to make your own ----------
  c.fillStyle = line;
  c.fillRect(44, FOOT, W - 88, 2);
  c.fillStyle = lime;
  c.fillRect(49, 586, 13, 17);
  c.fillStyle = bg;
  c.fillRect(50.5, 587.5, 10, 14);
  c.fillStyle = lime;
  c.fillRect(44, 581, 13, 17);
  set(27, display, heavy, 0.03);
  c.fillText('LOOKBACK', 76, 602);
  const after = 76 + width('LOOKBACK') + 22;
  let end = x1; // the address takes the right edge first, the jab gets what is left
  if (link) {
    c.fillStyle = ink;
    c.textAlign = 'right';
    const url = fit(link, 420, code, 15, 11);
    c.fillText(url, x1, 597);
    c.textAlign = 'left';
    const ax = x1 - width(url) - 36, px = 3; // stepped pixel arrow, same shape as the nav buttons
    c.fillStyle = lime;
    c.fillRect(ax, 592 - px * 0.5, px * 7, px);
    c.fillRect(ax + px * 4, 592 - px * 2.5, px, px * 5);
    c.fillRect(ax + px * 5, 592 - px * 1.5, px, px * 3);
    end = ax - 24;
  }
  c.fillStyle = dim;
  c.fillText(fit(JAB, end - after, label, 12, 8), after, 597);
  return canvas;
}
