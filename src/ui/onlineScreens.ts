import { PERSONALITIES, PLAYER_COLORS, TOKENS, TOKEN_BY_ID } from '../engine/data/rules';
import type { Personality, TokenId } from '../engine/types';
import { sound } from '../audio/Sound';
import { friendlyAuthError, type Invite, type Online, type PlayerProfile, type Room, type Seat } from '../online/Online';
import { show } from './screens';
import { $, $$, esc, money, toast } from './util';

const GOOGLE_G = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const avatar = (photo: string, name: string, cls = '') => photo
  ? `<img class="av ${cls}" src="${esc(photo)}" alt="" referrerpolicy="no-referrer">`
  : `<span class="av ${cls}">${esc((name || '?')[0].toUpperCase())}</span>`;
const dot = (on: boolean, inGame = false) => `<i class="dot ${on ? (inGame ? 'busy' : 'on') : ''}" title="${on ? (inGame ? 'In a game' : 'Online') : 'Offline'}"></i>`;
const fail = (err: unknown) => { sound.play('error'); toast(esc(friendlyAuthError(err)), 'error', 4000); };

export function googleButton(label = 'Continue with Google') {
  return `<button class="btn google lg" data-a="google">${GOOGLE_G}<span>${label}</span></button>`;
}

/* ───────────── account chip (menus only) ───────────── */
export function renderAccount(online: Online, visible: boolean) {
  let el = document.getElementById('account');
  if (!el) { el = document.createElement('div'); el.id = 'account'; document.body.appendChild(el); }
  el.hidden = !visible || !online.ready;
  if (el.hidden) return;
  const u = online.user, p = online.profile;
  const pending = online.invites.length + online.friends.filter(f => f.status === 'pending' && f.requester !== u?.uid).length;
  el.innerHTML = u
    ? `<button class="acct" data-acct="open" aria-label="Your account">${avatar(p?.photo ?? u.photoURL ?? '', p?.name ?? u.displayName ?? '')}<span>${esc(p?.name ?? u.displayName ?? 'You')}</span>${pending ? `<b class="badge">${pending}</b>` : ''}</button>`
    : `<button class="acct" data-acct="signin">${GOOGLE_G}<span>Sign in</span></button>`;
  el.querySelector('[data-acct="signin"]')?.addEventListener('click', () => online.signIn().catch(() => {}));
  el.querySelector('[data-acct="open"]')?.addEventListener('click', () => profileSheet(online));
}

export function profileSheet(online: Online) {
  const m = $('#modal'), u = online.user!, p = online.profile;
  m.innerHTML = `<div class="sheet profile">
    <button class="x" data-b="close" aria-label="Close">✕</button>
    <div class="pf-head">${avatar(p?.photo ?? '', p?.name ?? '', 'lg')}<div><h2>${esc(p?.name ?? u.displayName ?? 'You')}</h2><p class="muted sm">${esc(u.email ?? '')}</p></div></div>
    <div class="code-box"><small>Your friend code</small><b>${esc(p?.code ?? '')}</b><button class="btn sm" data-b="copy">Copy</button></div>
    <p class="muted sm">Share this code so friends can find you under Online → Players.</p>
    <div class="mini-stats"><div><small>Online games</small><b>${p?.games ?? 0}</b></div><div><small>Wins</small><b>${p?.wins ?? 0}</b></div><div><small>Signed in with</small><b>Google</b></div></div>
    <button class="btn" data-b="signout">Sign out</button>
  </div>`;
  m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ''; };
  m.onclick = e => { if (e.target === m) close(); };
  $('[data-b="close"]', m).addEventListener('click', close);
  $('[data-b="copy"]', m).addEventListener('click', () => { navigator.clipboard?.writeText(p?.code ?? ''); toast('Friend code copied', 'good'); });
  $('[data-b="signout"]', m).addEventListener('click', async () => { close(); await online.signOut(); toast('Signed out'); });
}

/* ───────────── sign-in gate for online play ───────────── */
export function signInScreen(online: Online, back: () => void, then: () => void) {
  show(`<div class="online card narrow">
    <button class="btn ghost" data-a="back">← Back</button>
    <div class="si-art">🌐</div>
    <h2>Play online</h2>
    <p class="muted">Sign in with Google to find players, add friends and invite them to a table. Local and AI games don’t need an account.</p>
    ${googleButton()}
    ${online.lastError ? `<p class="warnline">${esc(online.lastError)}</p>` : ''}
    <p class="fine">We use your name and photo for your public player profile. Your email is never shown to other players.</p>
  </div>`);
  $('[data-a="back"]').addEventListener('click', back);
  $('[data-a="google"]').addEventListener('click', async () => {
    try { await online.signIn(); if (online.user) then(); } catch { signInScreen(online, back, then); }
  });
}

/* ───────────── hub ───────────── */
type Tab = 'play' | 'players' | 'friends' | 'invites';
export interface HubHandlers { back(): void; openRoom(roomId: string): void; rejoin(room: Room): void }

export function hub(online: Online, h: HubHandlers, tab: Tab = 'play') {
  let results: PlayerProfile[] | null = null, onlineNow: PlayerProfile[] = [], tables: Room[] = [], games: Room[] = [], term = '';
  let busy = false;
  const me = online.user!.uid;
  const incomingReq = () => online.friends.filter(f => f.status === 'pending' && f.requester !== me);
  const render = () => {
    const tabs: [Tab, string, number][] = [['play', '🎲 Play', 0], ['players', '🔎 Players', 0], ['friends', '👥 Friends', incomingReq().length], ['invites', '✉️ Invites', online.invites.length]];
    show(`<div class="online">
      <header class="setup-head"><button class="btn ghost" data-a="back">← Menu</button><h2>Online</h2></header>
      <nav class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${k === tab}" class="tab ${k === tab ? 'on' : ''}" data-tab="${k}">${l}${n ? `<b class="badge">${n}</b>` : ''}</button>`).join('')}</nav>
      <section class="card">${body()}</section>
    </div>`);
    bind();
  };
  const playerRow = (p: { uid: string; name: string; photo: string }, prof?: PlayerProfile) => {
    const f = online.friendshipWith(p.uid);
    const friendBtn = !f ? `<button class="btn sm" data-add="${p.uid}">＋ Add friend</button>`
      : f.status === 'accepted' ? '<span class="tagline good">✓ Friends</span>'
      : f.requester === me ? '<span class="tagline">Request sent</span>' : `<button class="btn sm gold" data-accept="${f.id}">Accept request</button>`;
    const isOn = prof ? online.isOnline(prof) : false;
    return `<div class="prow-o">${avatar(p.photo, p.name)}<div class="po-name"><b>${esc(p.name)}</b><small>${dot(isOn, prof?.status === 'in-game')} ${isOn ? (prof?.status === 'in-game' ? 'In a game' : 'Online now') : 'Offline'}${prof?.games ? ` · ${prof.wins}/${prof.games} wins` : ''}</small></div>
      <div class="po-act">${friendBtn}<button class="btn sm primary" data-play="${p.uid}" data-name="${esc(p.name)}">🎲 Request to play</button></div></div>`;
  };
  const body = () => {
    if (tab === 'play') return `
      <div class="play-grid">
        <div class="pg-card"><h3>Start a table</h3><p class="muted sm">Create a table, then invite friends or let anyone join.</p>
          <label class="tg"><input type="checkbox" id="pub"> Public — list it under Open tables</label>
          <button class="btn gold lg" data-a="create">Create table</button></div>
        <div class="pg-card"><h3>Join with a code</h3><p class="muted sm">Ask the host for their 6-letter table code.</p>
          <input class="inp code-in" id="code" maxlength="6" placeholder="ABC123" autocomplete="off" autocapitalize="characters">
          <button class="btn primary lg" data-a="join">Join table</button></div>
      </div>
      <h4>Your games in progress</h4>
      ${games.length ? games.map(r => `<div class="prow-o"><span class="av">🎲</span><div class="po-name"><b>Table ${esc(r.code)}</b><small>Host: ${esc(r.hostName)}</small></div><div class="po-act"><button class="btn sm gold" data-rejoin="${r.id}">Rejoin</button></div></div>`).join('') : '<p class="muted sm">None right now.</p>'}
      <h4>Open tables <button class="link" data-a="refresh">Refresh</button></h4>
      ${tables.length ? tables.map(r => `<div class="prow-o"><span class="av">🃏</span><div class="po-name"><b>${esc(r.hostName)}’s table</b><small>Code ${esc(r.code)} · ${r.bots.length} bot${r.bots.length === 1 ? '' : 's'}</small></div><div class="po-act"><button class="btn sm primary" data-open="${r.id}">Join</button></div></div>`).join('') : '<p class="muted sm">No public tables are waiting. Create one!</p>'}`;
    if (tab === 'players') return `
      <form class="search" data-a="search"><input class="inp" id="q" value="${esc(term)}" placeholder="Search by name or friend code" autocomplete="off"><button class="btn primary">Search</button></form>
      ${results ? (results.length ? results.map(p => playerRow(p, p)).join('') : '<p class="muted sm">No players found. Try their friend code (Profile → Your friend code).</p>') : ''}
      <h4>Online now <button class="link" data-a="refresh">Refresh</button></h4>
      ${onlineNow.length ? onlineNow.map(p => playerRow(p, p)).join('') : '<p class="muted sm">Nobody else is online right now. Invite a friend with your code: <b>' + esc(online.profile?.code ?? '') + '</b></p>'}`;
    if (tab === 'friends') {
      const acc = online.friends.filter(f => f.status === 'accepted'), sent = online.friends.filter(f => f.status === 'pending' && f.requester === me);
      return `
      ${incomingReq().length ? `<h4>Friend requests</h4>${incomingReq().map(f => { const o = online.otherOf(f); return `<div class="prow-o">${avatar(o.photo, o.name)}<div class="po-name"><b>${esc(o.name)}</b><small>wants to be friends</small></div><div class="po-act"><button class="btn sm" data-remove="${f.id}">Decline</button><button class="btn sm gold" data-accept="${f.id}">Accept</button></div></div>`; }).join('')}` : ''}
      <h4>Friends (${acc.length})</h4>
      ${acc.length ? acc.map(f => { const o = online.otherOf(f); return `<div class="prow-o">${avatar(o.photo, o.name)}<div class="po-name"><b>${esc(o.name)}</b><small data-presence="${o.uid}">…</small></div><div class="po-act"><button class="btn sm" data-remove="${f.id}">Remove</button><button class="btn sm primary" data-play="${o.uid}" data-name="${esc(o.name)}">🎲 Invite to play</button></div></div>`; }).join('') : '<p class="muted sm">No friends yet. Find players in the Players tab.</p>'}
      ${sent.length ? `<h4>Sent requests</h4>${sent.map(f => { const o = online.otherOf(f); return `<div class="prow-o">${avatar(o.photo, o.name)}<div class="po-name"><b>${esc(o.name)}</b><small>Waiting for them to accept</small></div><div class="po-act"><button class="btn sm" data-remove="${f.id}">Cancel</button></div></div>`; }).join('')}` : ''}`;
    }
    return `
      <h4>Invitations to play</h4>
      ${online.invites.length ? online.invites.map(i => `<div class="prow-o">${avatar(i.fromPhoto, i.fromName)}<div class="po-name"><b>${esc(i.fromName)}</b><small>invited you to table ${esc(i.roomCode)}</small></div><div class="po-act"><button class="btn sm" data-decline="${i.id}">Decline</button><button class="btn sm gold" data-joininv="${i.id}">Join</button></div></div>`).join('') : '<p class="muted sm">No invitations right now.</p>'}
      ${online.sentInvites.length ? `<h4>Invites you sent</h4>${online.sentInvites.map(i => `<div class="prow-o"><span class="av">✉️</span><div class="po-name"><b>${esc(i.toName)}</b><small>Table ${esc(i.roomCode)} · waiting</small></div><div class="po-act"><button class="btn sm" data-cancel="${i.id}">Cancel</button><button class="btn sm" data-open="${i.roomId}">Open table</button></div></div>`).join('')}` : ''}`;
  };
  const act = (fn: () => Promise<unknown>) => async () => { if (busy) return; busy = true; try { await fn(); } catch (err) { fail(err); } finally { busy = false; } };
  const bind = () => {
    const s = $('#screen');
    $('[data-a="back"]', s).addEventListener('click', () => { unsub(); h.back(); });
    $$('[data-tab]', s).forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab as Tab; sound.play('click'); load(); render(); }));
    $('[data-a="create"]', s)?.addEventListener('click', act(async () => {
      const id = await online.createRoom({ public: ($('#pub') as HTMLInputElement).checked, rules: {}, token: 'car' });
      unsub(); h.openRoom(id);
    }));
    $('[data-a="join"]', s)?.addEventListener('click', act(async () => {
      const code = ($('#code') as HTMLInputElement).value.trim().toUpperCase();
      const r = code.length === 6 ? await online.findRoomByCode(code) : null;
      if (!r) { toast('No table with that code.', 'error'); return; }
      if (r.status === 'playing' && r.playerUids.includes(me)) { unsub(); h.rejoin(r); return; }
      if (r.status !== 'lobby') { toast('That game has already started.', 'error'); return; }
      unsub(); h.openRoom(r.id);
    }));
    $$('[data-open]', s).forEach(b => b.addEventListener('click', () => { unsub(); h.openRoom(b.dataset.open!); }));
    $$('[data-rejoin]', s).forEach(b => b.addEventListener('click', () => { const r = games.find(g => g.id === b.dataset.rejoin); if (r) { unsub(); h.rejoin(r); } }));
    $$('[data-a="refresh"]', s).forEach(b => b.addEventListener('click', () => load()));
    $('[data-a="search"]', s)?.addEventListener('submit', act(async () => {
      term = ($('#q') as HTMLInputElement).value;
      results = await online.searchPlayers(term);
      render();
    }));
    s.querySelector('form')?.addEventListener('submit', e => e.preventDefault());
    $$('[data-add]', s).forEach(b => b.addEventListener('click', act(async () => {
      const p = [...(results ?? []), ...onlineNow].find(x => x.uid === b.dataset.add)!;
      await online.requestFriend(p); toast(`Friend request sent to ${esc(p.name)}`, 'good');
    })));
    $$('[data-accept]', s).forEach(b => b.addEventListener('click', act(async () => { await online.acceptFriend(b.dataset.accept!); toast('You’re now friends!', 'good'); })));
    $$('[data-remove]', s).forEach(b => b.addEventListener('click', act(() => online.removeFriend(b.dataset.remove!))));
    $$('[data-play]', s).forEach(b => b.addEventListener('click', act(async () => {
      // "Request to play": open a private table and invite them to it.
      const id = await online.createRoom({ public: false, rules: {}, token: 'car' });
      const room = (await online.getRoom(id))!;
      await online.invite({ uid: b.dataset.play!, name: b.dataset.name! }, room);
      toast(`Invite sent to ${esc(b.dataset.name!)} — waiting at your table`, 'good', 3500);
      unsub(); h.openRoom(id);
    })));
    $$('[data-joininv]', s).forEach(b => b.addEventListener('click', act(async () => {
      const inv = online.invites.find(i => i.id === b.dataset.joininv)!;
      await online.respondInvite(inv.id, true); unsub(); h.openRoom(inv.roomId);
    })));
    $$('[data-decline]', s).forEach(b => b.addEventListener('click', act(() => online.respondInvite(b.dataset.decline!, false))));
    $$('[data-cancel]', s).forEach(b => b.addEventListener('click', act(() => online.cancelInvite(b.dataset.cancel!))));
    // presence for friends
    $$('[data-presence]', s).forEach(async el => {
      const p = await online.getPlayer(el.dataset.presence!).catch(() => null);
      const on = p ? online.isOnline(p) : false;
      el.innerHTML = `${dot(on, p?.status === 'in-game')} ${on ? (p?.status === 'in-game' ? 'In a game' : 'Online now') : 'Offline'}`;
    });
  };
  const load = async () => {
    try {
      if (tab === 'play') [tables, games] = await Promise.all([online.openTables(), online.myGames()]);
      if (tab === 'players') onlineNow = await online.onlinePlayers();
    } catch (err) { fail(err); }
    if (alive) render();
  };
  let alive = true;
  const off = online.subscribe(() => { if (alive && !busy) render(); });
  const unsub = () => { alive = false; off(); };
  render();
  load();
}

/* ───────────── table lobby ───────────── */
export interface LobbyHandlers { back(): void; started(room: Room): void; findPlayers(): void }

export function lobby(online: Online, roomId: string, h: LobbyHandlers) {
  const me = online.user!.uid;
  let room: Room | null = null, seats: Seat[] = [], joined = false, alive = true;
  let botPersona: Personality = 'balanced';
  const leave = async () => {
    alive = false; offRoom(); offSeats(); offOnline();
    if (room?.status === 'lobby') {
      if (room.host === me) await online.updateRoom(roomId, { status: 'closed' }).catch(() => {});
      else await online.leaveSeat(roomId).catch(() => {});
    }
  };
  const taken = () => new Set([...seats.map(s => s.token), ...(room?.bots ?? []).map(b => b.token)]);
  const freeToken = (): TokenId => TOKENS.find(t => !taken().has(t.id))?.id ?? 'car';
  const total = () => seats.length + (room?.bots.length ?? 0);
  const render = () => {
    if (!room) { show('<div class="online card narrow"><p>Loading table…</p></div>'); return; }
    const host = room.host === me;
    const mine = seats.find(s => s.uid === me);
    const humansReady = seats.filter(s => s.uid !== room!.host).every(s => s.ready);
    const canStart = host && total() >= 2 && humansReady;
    const friends = online.friends.filter(f => f.status === 'accepted').map(f => online.otherOf(f)).filter(o => !seats.some(s => s.uid === o.uid));
    const invited = new Set(online.sentInvites.filter(i => i.roomId === roomId).map(i => i.to));
    show(`<div class="online">
      <header class="setup-head"><button class="btn ghost" data-a="leave">← Leave table</button><h2>${host ? 'Your table' : `${esc(room.hostName)}’s table`}</h2></header>
      <section class="card table-head">
        <div class="code-box big"><small>Table code</small><b>${esc(room.code)}</b><button class="btn sm" data-a="copy">Copy</button></div>
        ${host ? `<label class="tg"><input type="checkbox" data-a="public" ${room.public ? 'checked' : ''}> Public table (anyone can find and join it)</label>` : `<p class="muted sm">${room.public ? 'Public table' : 'Private table'} · ${esc(room.hostName)} starts the game when everyone is ready.</p>`}
      </section>
      <section class="card">
        <div class="sec-title"><h3>Players (${total()}/6)</h3></div>
        <div class="seats">
          ${seats.map((s, i) => `<div class="seat" style="--pc:${PLAYER_COLORS[i]}">${avatar(s.photo, s.name)}<b>${esc(s.name)}${s.uid === me ? ' (you)' : ''}</b>
            <span class="seat-tok">${TOKEN_BY_ID[s.token].icon}</span>
            <small class="${s.uid === room!.host || s.ready ? 'good' : ''}">${s.uid === room!.host ? '👑 Host' : s.ready ? '✓ Ready' : 'Not ready'}</small></div>`).join('')}
          ${room.bots.map((b, k) => `<div class="seat" style="--pc:${PLAYER_COLORS[seats.length + k]}"><span class="av">🤖</span><b>${esc(b.name)}</b><span class="seat-tok">${TOKEN_BY_ID[b.token].icon}</span>
            <small>${PERSONALITIES[b.personality].label}</small>${host ? `<button class="link" data-rmbot="${b.id}">Remove</button>` : ''}</div>`).join('')}
        </div>
        ${mine ? `<h4>Your token</h4><div class="tokens">${TOKENS.map(t => `<button class="tok ${mine.token === t.id ? 'on' : ''}" style="--pc:${PLAYER_COLORS[seats.indexOf(mine)]}" data-tok="${t.id}" ${taken().has(t.id) && mine.token !== t.id ? 'disabled' : ''} title="${t.name}">${t.icon}</button>`).join('')}</div>` : ''}
        ${host ? `<div class="bot-row"><select class="inp" id="persona">${Object.entries(PERSONALITIES).map(([k, v]) => `<option value="${k}" ${k === botPersona ? 'selected' : ''}>${v.label}</option>`).join('')}</select><button class="btn" data-a="bot" ${total() >= 6 ? 'disabled' : ''}>＋ Add AI player</button></div>
          <div class="grid2"><label>Starting money<select class="inp" data-rule="startingCash">${[1000, 1500, 2000, 2500].map(v => `<option value="${v}" ${(room!.rules.startingCash ?? 1500) === v ? 'selected' : ''}>${money(v)}</option>`).join('')}</select></label>
          <label>Game duration<select class="inp" data-rule="timeLimitMin">${[[0, 'Unlimited'], [30, '30 minutes'], [60, '60 minutes'], [90, '90 minutes']].map(([v, l]) => `<option value="${v}" ${(room!.rules.timeLimitMin ?? 0) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>` : ''}
      </section>
      <section class="card">
        <div class="sec-title"><h3>Invite friends</h3><button class="link" data-a="find">Find more players →</button></div>
        ${friends.length ? friends.map(f => `<div class="prow-o">${avatar(f.photo, f.name)}<div class="po-name"><b>${esc(f.name)}</b></div><div class="po-act">${invited.has(f.uid) ? '<span class="tagline">Invited</span>' : `<button class="btn sm primary" data-inv="${f.uid}" data-name="${esc(f.name)}">Invite</button>`}</div></div>`).join('')
          : '<p class="muted sm">Your friends will appear here. Or share the table code above.</p>'}
      </section>
      <footer class="setup-foot">${host
        ? `<button class="btn gold lg" data-a="start" ${canStart ? '' : 'disabled'}>${total() < 2 ? 'Need at least 2 players' : humansReady ? 'Start game' : 'Waiting for players to be ready'}</button>`
        : mine ? `<button class="btn ${mine.ready ? '' : 'gold'} lg" data-a="ready">${mine.ready ? 'Not ready' : 'I’m ready'}</button>` : ''}</footer>
    </div>`);
    bind(host);
  };
  const guard = (fn: () => Promise<unknown>) => async () => { try { await fn(); } catch (err) { fail(err); } };
  const bind = (host: boolean) => {
    const s = $('#screen');
    $('[data-a="leave"]', s).addEventListener('click', async () => { await leave(); h.back(); });
    $('[data-a="copy"]', s).addEventListener('click', () => { navigator.clipboard?.writeText(room!.code); toast('Table code copied', 'good'); });
    $('[data-a="find"]', s).addEventListener('click', () => h.findPlayers());
    $('[data-a="public"]', s)?.addEventListener('change', guard(() => online.updateRoom(roomId, { public: ($('[data-a="public"]') as HTMLInputElement).checked })));
    $$('[data-tok]', s).forEach(b => b.addEventListener('click', guard(() => online.updateSeat(roomId, { token: b.dataset.tok as TokenId }))));
    $('[data-a="ready"]', s)?.addEventListener('click', guard(() => online.updateSeat(roomId, { ready: !seats.find(x => x.uid === me)!.ready })));
    $('#persona', s)?.addEventListener('change', e => { botPersona = (e.target as HTMLSelectElement).value as Personality; });
    $('[data-a="bot"]', s)?.addEventListener('click', guard(() => {
      const names = ['Robo Ravi', 'Byte Mei', 'Chip Leo', 'Echo Zara', 'Nova Kofi'];
      const bot = { id: `b${Date.now().toString(36)}`, name: names[room!.bots.length % names.length], token: freeToken(), personality: botPersona };
      return online.updateRoom(roomId, { bots: [...room!.bots, bot] });
    }));
    $$('[data-rmbot]', s).forEach(b => b.addEventListener('click', guard(() => online.updateRoom(roomId, { bots: room!.bots.filter(x => x.id !== b.dataset.rmbot) }))));
    $$('[data-rule]', s).forEach(sel => sel.addEventListener('change', guard(() => online.updateRoom(roomId, { rules: { ...room!.rules, [(sel as HTMLSelectElement).dataset.rule!]: Number((sel as HTMLSelectElement).value) } }))));
    $$('[data-inv]', s).forEach(b => b.addEventListener('click', guard(async () => { await online.invite({ uid: b.dataset.inv!, name: b.dataset.name! }, room!); toast(`Invite sent to ${esc(b.dataset.name!)}`, 'good'); })));
    $('[data-a="start"]', s)?.addEventListener('click', () => { if (host && room) { alive = false; offRoom(); offSeats(); offOnline(); h.started({ ...room, seats } as Room & { seats: Seat[] }); } });
  };
  const offRoom = online.watchRoom(roomId, async r => {
    if (!alive) return;
    room = r;
    if (!r || r.status === 'closed') { alive = false; offSeats(); offOnline(); toast('The host closed this table.', 'bad'); h.back(); return; }
    if (r.status === 'playing') {
      alive = false; offSeats(); offOnline(); offRoom();
      if (r.playerUids.includes(me)) h.started(r); else { toast('That game started without you.', 'bad'); h.back(); }
      return;
    }
    if (!joined && r.status === 'lobby') {
      joined = true;
      if (!seats.some(s => s.uid === me)) await online.takeSeat(roomId, freeToken()).catch(fail);
    }
    render();
  });
  const offSeats = online.watchSeats(roomId, s => { if (!alive) return; seats = s; render(); });
  const offOnline = online.subscribe(() => { if (alive) render(); });
  render();
}

/* ───────────── incoming invite pop-up ───────────── */
export function invitePopup(online: Online, inv: Invite, join: (roomId: string) => void) {
  let host = document.getElementById('invite-pops');
  if (!host) { host = document.createElement('div'); host.id = 'invite-pops'; document.body.appendChild(host); }
  const card = document.createElement('div');
  card.className = 'invite-pop';
  card.innerHTML = `${avatar(inv.fromPhoto, inv.fromName)}<div><b>${esc(inv.fromName)}</b><small>invited you to play Tycoon Table</small></div>
    <button class="btn sm" data-i="no">Decline</button><button class="btn sm gold" data-i="yes">Join</button>`;
  host.appendChild(card);
  sound.play('card');
  const done = () => card.remove();
  card.querySelector('[data-i="no"]')!.addEventListener('click', async () => { done(); await online.respondInvite(inv.id, false).catch(fail); });
  card.querySelector('[data-i="yes"]')!.addEventListener('click', async () => { done(); await online.respondInvite(inv.id, true).catch(fail); join(inv.roomId); });
  setTimeout(done, 30_000);
}
