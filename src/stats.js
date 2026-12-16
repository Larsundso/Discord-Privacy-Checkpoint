// Pure aggregation. Runs in the browser worker and in node (scripts/check.mjs).

export const WANTED = new Set(['leave_voice_channel', 'client_heartbeat', 'session_start']);
const HEARTBEAT_MS = 15 * 60 * 1000; // desktop heartbeat interval, measured on a real package
const DM_TYPES = new Set(['1', '3']); // voice channel_type: 1 = DM call, 3 = group DM call

const CUSTOM_EMOJI = /<(a?):(\w+):(\d+)>/g; // <a:name:id> is an animated emoji
const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

// isGame(name): true for real games (IGDB lookup, see gamename.js); defaults to counting every detected app.
export function createStats({ year, timeZone, isGame = () => true }) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  });
  const local = (ms) => {
    const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
    return { year: +p.year, day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour };
  };
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  const seen = new Set();
  const voice = []; // {start, end, guild, channel, type}
  const gameSlots = new Map(); // game -> Set of 15-min slot numbers
  const gameDays = new Set();
  const activeDays = new Set(); // any message, voice session, heartbeat or session start
  const profile = { username: null, globalName: null };
  const channels = new Map(); // channel id -> channel.json
  let meId = null;
  const names = { guild: new Map(), user: new Map(), dmChannel: new Map() };

  const msg = { count: 0, words: 0, byGuild: new Map(), byDm: new Map(), emoji: new Map() };
  const bump = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);

  return {
    /** one parsed line of Activity/<x>/events-*.json */
    event(e) {
      if (seen.has(e.event_id)) return; // reporting and tns overlap ~50%
      seen.add(e.event_id);
      const ts = Date.parse(e.timestamp.replaceAll('"', ''));
      const t = local(ts);
      if (t.year === year) activeDays.add(t.day);
      if (e.event_type === 'leave_voice_channel') {
        const dur = Number(e.duration);
        if (!dur) return;
        if (t.year !== year) return; // ponytail: session counted in the year it ended, no clipping at Jan 1
        voice.push({ start: ts - dur, end: ts, guild: e.guild_id, channel: e.channel_id, type: e.channel_type });
      } else if (e.event_type === 'client_heartbeat') {
        const game = e.client_heartbeat_current_game_name;
        if (!game || t.year !== year || !isGame(game)) return;
        if (!gameSlots.has(game)) gameSlots.set(game, new Set());
        gameSlots.get(game).add(Math.floor(ts / HEARTBEAT_MS));
        gameDays.add(t.day);
      }
    },

    /** Messages/<cid>/channel.json + messages.json */
    channel(ch, messages) {
      channels.set(ch.id, ch);
      if (ch.guild) names.guild.set(ch.guild.id, ch.guild.name);
      for (const m of messages) {
        const ts = Date.parse(m.Timestamp.replace(' ', 'T') + 'Z'); // archive timestamps are UTC (checked against snowflake ids)
        const t = local(ts);
        if (t.year !== year) continue;
        activeDays.add(t.day);
        const text = m.Contents || '';
        msg.count++;
        msg.words += text.split(/\s+/).filter(Boolean).length;
        if (ch.guild) bump(msg.byGuild, ch.guild.id);
        if (ch.type === 'DM') bump(msg.byDm, ch.id);
        countEmoji(text);
      }
    },

    user(u) {
      meId = u.id;
      profile.username = u.username;
      profile.globalName = u.global_name || null;
      for (const r of u.relationships || []) names.user.set(r.id, r.user?.global_name || r.user?.username);
    },
    index(idx) {
      for (const [id, label] of Object.entries(idx)) {
        const m = /^Direct Message with (.+)$/.exec(label || '');
        if (m) names.dmChannel.set(id, m[1]);
      }
    },
    guild(g) { names.guild.set(g.id, g.name); },

    finish() {
      // total + hour-of-day on merged intervals, so two devices in one call count once
      const sorted = [...voice].sort((a, b) => a.start - b.start);
      const merged = [];
      for (const v of sorted) {
        const last = merged.at(-1);
        if (last && v.start <= last.end) last.end = Math.max(last.end, v.end);
        else merged.push({ start: v.start, end: v.end });
      }
      const hours = new Array(24).fill(0);
      let voiceMs = 0;
      for (const { start, end } of merged) {
        voiceMs += end - start;
        for (let t = start; t < end; t += 60000) hours[local(t).hour] += Math.min(60000, end - t) / 60000;
      }

      const voiceByGuild = new Map();
      const callByUser = new Map();
      for (const v of voice) {
        const ms = v.end - v.start;
        if (v.guild && !DM_TYPES.has(v.type)) bump(voiceByGuild, v.guild, ms);
        if (DM_TYPES.has(v.type)) {
          for (const id of channels.get(v.channel)?.recipients || []) if (id !== meId) bump(callByUser, id, ms);
        }
      }

      const guildIds = new Set([...msg.byGuild.keys(), ...voiceByGuild.keys()]);
      const servers = [...guildIds].map((id) => ({
        id, name: names.guild.get(id) || `Server ${id}`,
        messages: msg.byGuild.get(id) || 0, voiceMinutes: Math.round((voiceByGuild.get(id) || 0) / 60000),
      })).sort((a, b) => b.messages + b.voiceMinutes - (a.messages + a.voiceMinutes)).slice(0, 5);

      const people = [...msg.byDm].map(([cid, count]) => {
        const uid = channels.get(cid).recipients.find((r) => r !== meId);
        return {
          name: names.dmChannel.get(cid) || names.user.get(uid) || uid,
          dms: count, callHours: round1((callByUser.get(uid) || 0) / 3.6e6),
        };
      }).sort((a, b) => b.dms - a.dms).slice(0, 3); // ponytail: ranked by DMs sent; server voice has no co-participant data

      const games = [...gameSlots].map(([name, slots]) => ({ name, hours: round1(slots.size * HEARTBEAT_MS / 3.6e6) }))
        .sort((a, b) => b.hours - a.hours);

      return {
        year,
        messages: msg.count,
        words: msg.words,
        voiceMinutes: Math.round(voiceMs / 60000),
        voiceHours: hours.map(Math.round),
        peakHour: hours.indexOf(Math.max(...hours)),
        servers,
        emoji: [...msg.emoji].map(([k, count]) => ({ ...JSON.parse(k), count })).sort((a, b) => b.count - a.count).slice(0, 5),
        gamesPlayed: games.length,
        games: games.slice(0, 5),
        gameDays: gameDays.size,
        activeDays: activeDays.size,
        emojiTotal: [...msg.emoji.values()].reduce((a, b) => a + b, 0),
        profile,
        people,
      };
    },
  };

  function countEmoji(text) {
    for (const m of text.matchAll(CUSTOM_EMOJI)) bump(msg.emoji, JSON.stringify({ name: `:${m[2]}:`, id: m[3], ...(m[1] && { animated: true }) }));
    const rest = text.replace(CUSTOM_EMOJI, '');
    if (!PICTO.test(rest)) return;
    for (const { segment } of segmenter.segment(rest)) {
      if (PICTO.test(segment)) bump(msg.emoji, JSON.stringify({ name: segment }));
    }
  }
}

const round1 = (n) => Math.round(n * 10) / 10;
