/* Screens for online rooms, the daily challenge, login-streak rewards and records. */
import { BOARDS, type BoardId } from '../engine/data/boards';
import { PERSONALITIES, TOKENS, TOKEN_BY_ID } from '../engine/data/rules';
import type { PlayerConfig } from '../engine/GameEngine';
import type { Rules, SkinId, TokenId } from '../engine/types';
import { sound } from '../audio/Sound';
import { SKINS, dayKey, type DailyInfo, type Meta } from '../meta';
import { cleanNick, type LbEntry, type LbPrefs } from '../net/leaderboard';
import { MAX_SEATS, normCode, type Room, type Seat } from '../net/room';
import { $, $$, esc } from './util';
import { rulesSummary, show } from './screens';

const screen = () => $('#screen');
const on = (sel: string, fn: (el: HTMLElement) => void) =>
  $$(sel, screen()).forEach(el => el.addEventListener('click', () => { if (!(el as HTMLButtonElement).disabled) { sound.play('click'); fn(el); } }));

/* ───────────── Online: host or join ───────────── */
export interface OnlineProfile { name: string; token: TokenId; skin: SkinId }
export function onlineHub(me: OnlineProfile, h: { host(me: OnlineProfile): void; join(code: string, me: OnlineProfile): void; back(): void }, error = '', busy = '') {
  const render = () => {
    show(`<div class="online card">
      <header class="setup-head"><button class="btn ghost" data-a="back">← Back</button><h2>Online Room</h2></header>
      <p class="muted">Play friends on their own phones. The host's device runs the game; everyone else joins with a 5-character code.</p>
      <label>Your name<input class="inp" id="on-name" maxlength="14" value="${esc(me.name)}"></label>
      <div class="tokens">${TOKENS.map(t => `<button class="tok ${me.token === t.id ? 'on' : ''}" data-tok="${t.id}" title="${t.name}">${t.icon}</button>`).join('')}</div>
      <div class="online-grid">
        <section><h3>Host</h3><p class="muted sm">Pick the board and house rules, add AI players, then share the code.</p>
          <button class="btn gold lg" data-a="host" ${busy ? 'disabled' : ''}>Create a room</button></section>
        <section><h3>Join</h3><input class="inp code-in" id="on-code" maxlength="5" placeholder="CODE" autocomplete="off" autocapitalize="characters">
          <button class="btn primary lg" data-a="join" ${busy ? 'disabled' : ''}>Join room</button></section>
      </div>
      ${busy ? `<p class="muted">${esc(busy)}</p>` : ''}
      ${error ? `<p class="warnline">${esc(error)}</p>` : ''}
    </div>`);
    const name = $<HTMLInputElement>('#on-name');
    name.addEventListener('input', () => { me.name = name.value; });
    const code = $<HTMLInputElement>('#on-code');
    code.addEventListener('input', () => { code.value = normCode(code.value); });
    on('[data-tok]', el => { me.token = el.dataset.tok as TokenId; render(); });
    on('[data-a="back"]', () => h.back());
    on('[data-a="host"]', () => h.host(me));
    on('[data-a="join"]', () => h.join(code.value, me));
  };
  render();
}

export function onlineLobby(room: Room, h: { start(): void; leave(): void }) {
  const render = () => {
    const m = room.meta;
    if (!m) { show(`<div class="lobby"><h2>Room closed</h2><p class="muted">The host closed room ${room.code}.</p><button class="btn gold" data-a="leave">Back to menu</button></div>`); on('[data-a="leave"]', () => h.leave()); return; }
    const seats = room.orderedSeats();
    const ai = JSON.parse(m.ai || '[]') as PlayerConfig[];
    const rules = { ...JSON.parse(m.rules || '{}') } as Rules;
    const total = Math.min(MAX_SEATS, seats.length + ai.length);
    const b = BOARDS[m.board as BoardId] ?? BOARDS.classic;
    const seatCard = (uid: string, s: Seat, i: number) => `<div class="lp" style="animation-delay:${i * 80}ms">
      <div class="lp-tok">${TOKEN_BY_ID[s.token]?.icon ?? '❔'}</div><b>${esc(s.name)}${uid === room.uid ? ' (you)' : ''}</b>
      <small>${uid === m.host ? 'Host' : 'Player'}${s.skin && s.skin !== 'classic' ? ` · ✨ ${s.skin}` : ''}</small>
      <span class="ready ${s.online === false ? 'off' : ''}">${s.online === false ? '○ Offline' : '✓ Here'}</span></div>`;
    show(`<div class="lobby">
      <h2>Room code</h2>
      <div class="room-code" aria-label="Room code">${room.code.split('').map(c => `<span>${c}</span>`).join('')}</div>
      <p class="muted">${b.flag} ${esc(b.name)} · ${esc(rulesSummary({ ...rules } as Rules))}</p>
      <div class="lobby-players">${seats.map(([u, s], i) => seatCard(u, s, i)).join('')}
        ${ai.slice(0, MAX_SEATS - seats.length).map((p, i) => `<div class="lp"><div class="lp-tok">${TOKEN_BY_ID[p.token].icon}</div><b>${esc(p.name)}</b><small>AI · ${PERSONALITIES[p.personality!].label}</small><span class="ready">🤖</span></div>`).join('')}
      </div>
      <p class="muted sm">${total}/${MAX_SEATS} seats. ${room.isHost ? 'Share the code; start when everyone is in.' : 'Waiting for the host to start…'}</p>
      <div class="row2"><button class="btn" data-a="share">Copy invite</button><button class="btn" data-a="leave">Leave</button>
      ${room.isHost ? `<button class="btn gold lg" data-a="start" ${total < 2 ? 'disabled' : ''}>Start game</button>` : ''}</div>
    </div>`);
    on('[data-a="leave"]', () => h.leave());
    on('[data-a="start"]', () => h.start());
    on('[data-a="share"]', el => {
      const text = `Join my Tycoon Table room: code ${room.code} — ${location.origin}`;
      if (navigator.share) void navigator.share({ title: 'Tycoon Table', text }).catch(() => {});
      else void navigator.clipboard?.writeText(text).then(() => { el.textContent = 'Copied!'; });
    });
  };
  return render;
}

/* ───────────── Daily challenge ───────────── */
export interface LbHooks {
  prefs: LbPrefs;
  /** Load a day's shared board. Rejects with a readable message when online play isn't available. */
  load(date: string): Promise<LbEntry[]>;
  /** Save the opt-in choice and nickname (posting today's best when turning on, taking it down when turning off). */
  save(p: LbPrefs): Promise<void>;
}
export function dailyScreen(d: DailyInfo, meta: Meta, h: { play(): void; back(): void; resume: (() => void) | null; lb: LbHooks }) {
  const b = BOARDS[d.board];
  const today = meta.daily[d.date];
  const recent = Object.entries(meta.daily).sort(([a], [b2]) => b2.localeCompare(a)).slice(0, 7);
  show(`<div class="daily card">
    <header class="setup-head"><button class="btn ghost" data-a="back">← Back</button><h2>📅 Daily Challenge</h2></header>
    <p class="muted">Everyone gets the same game today: same dice, same cards, same rivals. Finish richest to win.</p>
    <div class="daily-hero"><div><small>${esc(d.date)}</small><h3>${b.flag} ${esc(b.name)}</h3>
      <p>${d.rounds} rounds · start with ${b.currency.symbol}${d.cash.toLocaleString(b.currency.locale)}</p>
      <p class="sm">Rivals: ${d.rivals.map(r => `<b>${esc(r.name)}</b> <small>(${PERSONALITIES[r.personality].label})</small>`).join(', ')}</p></div>
      <div class="daily-status">${today ? (today.won ? '<span class="flag good">🏆 Won today</span>' : `<span class="flag">Best today: #${today.place}</span>`) : '<span class="flag">Not played yet</span>'}</div></div>
    <div class="row2">${h.resume ? '<button class="btn" data-a="resume">▶ Continue today’s game</button>' : ''}<button class="btn gold lg" data-a="play">${today ? 'Play again' : 'Play today’s challenge'}</button></div>
    <h4>Last 7 days</h4>
    <div class="table-wrap"><table class="lb"><thead><tr><th>Date</th><th>Place</th><th>Net worth</th><th>Rounds</th></tr></thead><tbody>
      ${recent.map(([k, r]) => `<tr class="${r.won ? 'win' : ''}"><td>${k}${k === dayKey() ? ' (today)' : ''}</td><td>${r.won ? '🏆 1st' : `#${r.place}`}</td><td>${r.worth.toLocaleString()}</td><td>${r.rounds}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No daily games yet.</td></tr>'}
    </tbody></table></div>
    <p class="muted sm">Daily wins so far: <b>${meta.dailyWins}</b></p>
    <section class="lb-shared" id="lb-shared"></section>
  </div>`);
  on('[data-a="back"]', () => h.back());
  on('[data-a="play"]', () => h.play());
  on('[data-a="resume"]', () => h.resume?.());
  sharedBoard(d.date, h.lb);
}

/** The shared (online) leaderboard for the daily challenge. Opt-in, nickname only. */
function sharedBoard(today: string, lb: LbHooks) {
  const box = $('#lb-shared');
  const yesterday = (() => { const [y, m, dd] = today.split('-').map(Number); return dayKey(new Date(y, m - 1, dd - 1)); })();
  let date = today;
  let msg = '';
  let busy = false;
  const render = (rows: LbEntry[] | null, err = '') => {
    const p = lb.prefs;
    box.innerHTML = `<h4>🌍 Everyone’s scores</h4>
      <div class="seg" role="tablist">${[[today, 'Today'], [yesterday, 'Yesterday']].map(([k, l]) => `<button class="btn ${date === k ? 'on' : ''}" data-lbday="${k}" role="tab" aria-selected="${date === k}">${l}</button>`).join('')}</div>
      ${err ? `<p class="warnline">${esc(err)}</p>` : rows == null ? '<p class="muted sm">Loading…</p>' : `<div class="table-wrap"><table class="lb"><thead><tr><th>#</th><th>Player</th><th>Result</th><th>Net worth</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="${r.me ? 'me' : ''} ${r.won ? 'win' : ''}"><td>${r.rank || '–'}</td><td>${esc(r.name)}${r.me ? ' (you)' : ''}</td><td>${r.won ? '🏆 Won' : `#${r.place} of 4`}</td><td>${r.worth.toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No scores posted for this day yet.</td></tr>'}
      </tbody></table></div>`}
      <div class="lb-opt">
        <label class="switch"><input type="checkbox" id="lb-on" ${p.optIn ? 'checked' : ''}> Post my daily results here</label>
        <label class="lb-nick">Nickname<input class="inp" id="lb-nick" maxlength="14" value="${esc(p.name)}" placeholder="2–14 letters" autocomplete="off"></label>
        <button class="btn" data-lb="save" ${busy ? 'disabled' : ''}>Save</button>
      </div>
      <p class="muted sm">Only your nickname and your daily result (place, net worth, rounds) are shared. Turn it off any time to take today’s entry down.</p>
      ${msg ? `<p class="sm">${esc(msg)}</p>` : ''}`;
    $$('[data-lbday]', box).forEach(b => b.addEventListener('click', () => { date = b.dataset.lbday!; load(); }));
    $('[data-lb="save"]', box).addEventListener('click', async () => {
      const optIn = $<HTMLInputElement>('#lb-on', box).checked;
      const raw = $<HTMLInputElement>('#lb-nick', box).value;
      const name = cleanNick(raw);
      if (optIn && !name) { msg = 'Pick a nickname of 2–14 letters or numbers (no links or symbols).'; render(rows, err); return; }
      busy = true; msg = 'Saving…'; render(rows, err);
      try { await lb.save({ optIn, name: name ?? raw.trim().slice(0, 14) }); msg = optIn ? 'Saved. Your best result today is on the board.' : 'Saved. Your results stay on this device.'; }
      catch (e) { msg = (e as Error).message || 'Could not save.'; }
      busy = false; load();
    });
  };
  const load = () => {
    render(null);
    lb.load(date).then(rows => render(rows), e => render([], (e as Error).message || 'Could not load the leaderboard.'));
  };
  load();
}

/* ───────────── Login streak + token skins ───────────── */
export function rewardsScreen(meta: Meta, back: () => void, onPick: (s: SkinId) => void) {
  const render = () => {
    const days = Array.from({ length: 14 }, (_, i) => i + 1);
    show(`<div class="rewards card">
      <header class="setup-head"><button class="btn ghost" data-a="back">← Back</button><h2>🔥 Daily rewards</h2></header>
      <p class="muted">Open Tycoon Table on consecutive days to grow your streak and unlock token finishes. Rewards are cosmetic only.</p>
      <div class="streak-strip">${days.map(n => {
        const skin = SKINS.find(s => s.day === n);
        return `<div class="sday ${n <= meta.streak ? 'done' : ''} ${n === meta.streak ? 'today' : ''}"><small>Day ${n}</small>${skin ? `<i style="background:${skin.swatch}"></i><b>${skin.name}</b>` : '<span>🔥</span>'}</div>`;
      }).join('')}</div>
      <p>Current streak <b>${meta.streak}</b> day${meta.streak === 1 ? '' : 's'} · best <b>${meta.bestStreak}</b></p>
      <h4>Your token finish</h4>
      <div class="skins">${SKINS.map(s => {
        const own = meta.skins.includes(s.id);
        return `<button class="skin-pick ${meta.skin === s.id ? 'on' : ''}" data-skin="${s.id}" ${own ? '' : 'disabled'}><i style="background:${s.swatch}"></i><b>${s.name}</b><small>${own ? (meta.skin === s.id ? 'Equipped' : 'Tap to use') : `🔒 Day ${s.day} streak`}</small></button>`;
      }).join('')}</div>
    </div>`);
    on('[data-a="back"]', back);
    on('[data-skin]', el => { onPick(el.dataset.skin as SkinId); render(); });
  };
  render();
}

/** One-time popup when today's visit grows the streak. */
export function streakToast(meta: Meta, unlocked: SkinId[], open: () => void) {
  const m = $('#modal');
  const names = unlocked.map(id => SKINS.find(s => s.id === id)!).filter(s => s.id !== 'classic');
  m.innerHTML = `<div class="sheet notice streak-pop"><div class="n-ico">🔥</div><h2>Day ${meta.streak} streak!</h2>
    <p>${names.length ? `New token finish unlocked: <b>${names.map(s => s.name).join(', ')}</b>.` : `Come back tomorrow to keep it going.${SKINS.find(s => s.day > meta.bestStreak) ? ` Next unlock on day ${SKINS.find(s => s.day > meta.bestStreak)!.day}.` : ''}`}</p>
    ${names.length ? `<div class="skins">${names.map(s => `<span class="skin-pick on"><i style="background:${s.swatch}"></i><b>${s.name}</b></span>`).join('')}</div>` : ''}
    <div class="row2"><button class="btn" data-x="see">See rewards</button><button class="btn gold" data-x="ok">Nice!</button></div></div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ''; };
  $('[data-x="ok"]', m).addEventListener('click', close);
  $('[data-x="see"]', m).addEventListener('click', () => { close(); open(); });
}

/* ───────────── Records ───────────── */
export function recordsScreen(meta: Meta, stats: { games: number; wins: number; aiWins: number; hotels: number; botsBankrupted: number }, back: () => void) {
  const row = (k: string, v: string | number) => `<div><small>${k}</small><b>${v}</b></div>`;
  show(`<div class="records card">
    <header class="setup-head"><button class="btn ghost" data-a="back">← Back</button><h2>🏆 Records</h2></header>
    <div class="mini-stats four">
      ${row('Games finished', stats.games)}${row('Wins', stats.wins)}${row('Wins vs AI', stats.aiWins)}${row('Daily wins', meta.dailyWins)}
      ${row('Online games', meta.onlineGames)}${row('Online wins', meta.onlineWins)}${row('Hotels built', stats.hotels)}${row('Bots bankrupted', stats.botsBankrupted)}
      ${row('Login streak', meta.streak)}${row('Best streak', meta.bestStreak)}${row('Finishes owned', meta.skins.length)}
    </div>
    <p class="muted sm">Play Tycoon Table on <b>games.baniantreee.com</b> to send your wins (as your score), trophies and this progress to your Baniantree account, where they are saved across devices.</p>
  </div>`);
  on('[data-a="back"]', back);
}
