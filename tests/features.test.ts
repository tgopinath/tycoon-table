import { describe, expect, it } from 'vitest';
import { GameEngine, type GameConfig } from '../src/engine/GameEngine';
import { decide, safeAction } from '../src/engine/AIManager';
import * as M from '../src/engine/managers';
import { TILES, GROUPS } from '../src/engine/data/board';
import { CARD_BY_ID, DECK_TITLE } from '../src/engine/data/cards';
import { BOARDS, board, cash, setBoard } from '../src/engine/data/boards';
import { MemoryHub } from '../src/net/transport';
import { Room, packState } from '../src/net/room';
import { checkIn, dailyConfig, dailyInfo, mergeMeta, recordDaily, type Meta } from '../src/meta';
import type { Action, GameState } from '../src/engine/types';

const players = (n: number, ai = true) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, token: (['car', 'ship', 'cat', 'dog'] as const)[i], color: '#f00', isAI: ai, personality: 'balanced' as const }));

/** Run AI moves until the game ends or `max` actions. */
function autoplay(e: GameEngine, max = 6000) {
  for (let i = 0; i < max && e.s.phase !== 'over'; i++) {
    const a = decide(e.s, e.actor!.id, e.random) ?? safeAction(e.s, e.actor!.id);
    const r = e.dispatch(a!);
    if (!r.ok) e.dispatch(safeAction(e.s, e.actor!.id)!);
  }
}

describe('Indian board', () => {
  it('swaps names, colours, cards and currency, and back', () => {
    setBoard('india');
    expect(TILES[39].name).toBe('Malabar Hill');
    expect(GROUPS.find(g => g.id === 'navy')!.name).toBe('Island City');
    expect(DECK_TITLE.chance).toBe('Kismat');
    expect(CARD_BY_ID.c14.text).toContain('Malabar Hill');
    expect(cash(1500)).toBe('₹1,500');
    expect(cash(150000)).toBe('₹1,50,000');
    setBoard('classic');
    expect(TILES[39].name).toBe('Royal Marina');
    expect(cash(1500)).toBe('$1,500');
  });
  it('every India card mentioning a place points at that tile', () => {
    const india = BOARDS.india;
    for (const c of Object.values(CARD_BY_ID)) {
      expect(india.cards[c.id], c.id).toBeTruthy();
      if (c.effect.type === 'moveTo' && c.effect.tile !== 0) expect(india.cards[c.id]).toContain(india.tiles[c.effect.tile]);
    }
  });
  it('a game on the India board remembers its board when resumed', () => {
    const e = GameEngine.create({ mode: 'single', board: 'india', players: players(3) });
    expect(e.s.board).toBe('india');
    setBoard('classic');
    const resumed = new GameEngine(JSON.parse(JSON.stringify(e.s)));
    expect(board().id).toBe('india');
    expect(TILES[1].name).toBe('Chandni Chowk');
    autoplay(resumed, 400);
    expect(resumed.s.log.some(l => l.text.includes('₹'))).toBe(true);
    setBoard('classic');
  });
});

describe('House rules', () => {
  it('double rent on full sets can be switched off', () => {
    const e = GameEngine.create({ mode: 'local', players: players(2, false), rules: { fullSetDoubleRent: false } });
    e.s.props[1].owner = 'p1'; e.s.props[3].owner = 'p1';
    expect(M.calcRent(e.s, 1, 7)).toBe(2);
    e.s.rules.fullSetDoubleRent = true;
    expect(M.calcRent(e.s, 1, 7)).toBe(4);
  });
  it('even-building off lets you stack one street', () => {
    const e = GameEngine.create({ mode: 'local', players: players(2, false), rules: { evenBuild: false } });
    e.s.props[1].owner = 'p1'; e.s.props[3].owner = 'p1';
    expect(M.canBuild(e.s, 'p1', 1)).toBeNull();
    e.s.props[1].houses = 2;
    expect(M.canBuild(e.s, 'p1', 1)).toBeNull();
    e.s.rules.evenBuild = true;
    expect(M.canBuild(e.s, 'p1', 1)).toMatch(/evenly/);
  });
  it('starting cash, no auctions and the jackpot pot apply', () => {
    const e = GameEngine.create({ mode: 'local', players: players(2, false), rules: { startingCash: 2500, auctions: false, freeParkingPot: true } });
    expect(e.s.players[0].cash).toBe(2500);
    const q: number[] = [];
    const e2 = new GameEngine(e.s, () => q.shift() ?? 0.5);
    q.push(0.01, 1 / 6 + 0.01); // 1 + 2 → tile 3 (buy)
    expect(e2.dispatch({ type: 'roll', playerId: 'p1' }).ok).toBe(true);
    const h = e2.s.queue[0];
    expect(h.kind).toBe('buy');
    e2.dispatch({ type: 'decline', playerId: 'p1', promptId: h.id });
    expect(e2.s.queue.length).toBe(0); // no auction
  });
  it('game length in rounds ends the game, ranked by net worth', () => {
    const e = GameEngine.create({ mode: 'single', players: players(3), rules: { maxRounds: 4 } });
    autoplay(e);
    expect(e.s.phase).toBe('over');
    expect(['rounds', 'last']).toContain(e.s.endReason);
    expect(e.s.round).toBeLessThanOrEqual(4);
  });
  it('the timer’s safe move always progresses the game', () => {
    const e = GameEngine.create({ mode: 'local', players: players(3, false), rules: { turnTimerSec: 30 } });
    for (let i = 0; i < 3000 && e.s.phase !== 'over'; i++) {
      const a = safeAction(e.s, e.actor!.id)!;
      expect(a).toBeTruthy();
      const r = e.dispatch(a);
      expect(r.error).toBeUndefined();
    }
    expect(e.s.round).toBeGreaterThan(5);
  });
});

describe('Daily challenge', () => {
  const play = (cfg: GameConfig, moves: number) => {
    const e = GameEngine.create(cfg);
    // the human plays the safe move every time
    for (let i = 0; i < moves && e.s.phase !== 'over'; i++) {
      const p = e.actor!;
      const a = p.isAI ? decide(e.s, p.id, e.random) ?? safeAction(e.s, p.id) : safeAction(e.s, p.id);
      e.dispatch(a!);
    }
    return e;
  };
  it('the same date gives the same game', () => {
    const d = dailyInfo('2026-12-15');
    expect(dailyInfo('2026-12-15')).toEqual(d);
    const a = play(dailyConfig(d, 'classic'), 500), b = play(dailyConfig(d, 'gold'), 500);
    expect(a.s.transactions.map(t => t.amount)).toEqual(b.s.transactions.map(t => t.amount));
    expect(a.s.players.map(p => p.cash)).toEqual(b.s.players.map(p => p.cash));
    expect(b.s.players[0].skin).toBe('gold');
    setBoard('classic');
  });
  it('a saved daily game resumes on the same dice', () => {
    const d = dailyInfo('2026-12-16');
    const a = play(dailyConfig(d, 'classic'), 200);
    const copy = new GameEngine(JSON.parse(JSON.stringify(a.s)));
    const rolls = (e: GameEngine) => { const out: number[] = []; for (let i = 0; i < 300 && e.s.phase !== 'over'; i++) { const p = e.actor!; e.dispatch((p.isAI ? decide(e.s, p.id, e.random) : null) ?? safeAction(e.s, p.id)!); if (e.s.lastDice) out.push(e.s.lastDice[0] * 10 + e.s.lastDice[1]); } return out; };
    expect(rolls(copy)).toEqual(rolls(a));
    setBoard('classic');
  });
  it('different dates differ', () => {
    expect(dailyInfo('2026-12-15').seed).not.toBe(dailyInfo('2026-12-17').seed);
  });
});

describe('Login streak and skins', () => {
  const fresh = (): Meta => ({ v: 1, lastDay: null, streak: 0, bestStreak: 0, skins: ['classic'], skin: 'classic', daily: {}, dailyWins: 0, onlineGames: 0, onlineWins: 0 });
  it('counts consecutive days and unlocks skins', () => {
    const m = fresh();
    expect(checkIn(m, '2026-12-01').fresh).toBe(true);
    expect(checkIn(m, '2026-12-01').fresh).toBe(false);
    expect(checkIn(m, '2026-12-02').unlocked).toEqual(['chrome']);
    expect(checkIn(m, '2026-12-03').unlocked).toEqual(['gold']);
    expect(m.streak).toBe(3);
    checkIn(m, '2026-12-05');
    expect(m.streak).toBe(1);
    expect(m.skins).toContain('gold'); // unlocks are kept
    checkIn(m, '2026-12-31'); checkIn(m, '2027-01-01');
    expect(m.streak).toBe(2); // across a month/year boundary
  });
  it('merges cloud progress without losing anything', () => {
    const m = fresh();
    mergeMeta(m, { v: 1, bestStreak: 7, skins: ['neon', 'bogus' as never], lastDay: '2026-12-10', streak: 7, daily: { '2026-12-10': { won: true, worth: 3000, rounds: 20, place: 1 } }, dailyWins: 2 });
    expect(m.skins).toEqual(['classic', 'neon']);
    expect(m.bestStreak).toBe(7);
    expect(m.dailyWins).toBe(2);
    recordDaily(m, '2026-12-11', { won: false, worth: 100, rounds: 20, place: 3 });
    recordDaily(m, '2026-12-11', { won: true, worth: 50, rounds: 20, place: 1 });
    expect(m.daily['2026-12-11'].won).toBe(true);
    expect(m.dailyWins).toBe(3);
  });
});

describe('Online rooms (host-authoritative, in-memory backend)', () => {
  const tick = () => new Promise(r => setTimeout(r, 0));
  it('host creates, guest joins by code, actions sync and state mirrors', async () => {
    const hub = new MemoryHub();
    const host = await Room.create(hub.transport('uidH'), { name: 'Host', token: 'car' }, 'india', { startingCash: 2000, turnTimerSec: 60 }, [{ name: 'Bot', token: 'car', color: '', isAI: true, personality: 'aggressive' }]);
    expect(host.code).toMatch(/^[A-Z0-9]{5}$/);
    await expect(Room.join(hub.transport('uidX'), 'ZZZZZ', { name: 'X', token: 'cat' })).rejects.toThrow(/No room/);
    const guest = await Room.join(hub.transport('uidG'), host.code.toLowerCase(), { name: 'Guest', token: 'car', skin: 'gold' });
    host.watch(() => {}); guest.watch(() => {});
    await tick(); await tick();
    const cfg = host.gameConfig();
    expect(cfg.players.map(p => [p.name, p.isAI, p.uid ?? null])).toEqual([['Host', false, 'uidH'], ['Guest', false, 'uidG'], ['Bot', true, null]]);
    expect(new Set(cfg.players.map(p => p.token)).size).toBe(3); // tokens de-duplicated
    expect(cfg.rules).toMatchObject({ startingCash: 2000, turnTimerSec: 60 });
    const e = GameEngine.create(cfg);
    expect(e.s.board).toBe('india');
    await host.start(e.s);
    await tick();
    await expect(Room.join(hub.transport('uidLate'), host.code, { name: 'Late', token: 'dog' })).rejects.toThrow(/started/);

    // guest mirror
    let mirror: GameState | null = null;
    guest.onState(st => { mirror = st; });
    // host applies only actions for seats the sender controls
    const applied: Action[] = [];
    host.onAction((by, a) => {
      const pid = 'playerId' in a ? a.playerId : null;
      if (pid && e.s.players.find(p => p.id === pid)?.uid === by && e.dispatch(a).ok) {
        applied.push(a);
        void host.publish(e.s, e.drainEvents());
      }
    });
    e.dispatch({ type: 'roll', playerId: 'p1' }); void host.publish(e.s, e.drainEvents());
    await tick(); await tick();
    expect(mirror!.version).toBe(e.s.version);
    // drive the game: host plays p1 and the bot, guest sends p2's moves
    for (let i = 0; i < 400 && e.s.phase !== 'over'; i++) {
      const actor = e.actor!;
      const a = actor.isAI ? decide(e.s, actor.id) ?? safeAction(e.s, actor.id) : safeAction(e.s, actor.id);
      if (actor.uid === 'uidG') { await guest.send(a!); await tick(); await tick(); }
      else { e.dispatch(a!); void host.publish(e.s, e.drainEvents()); }
    }
    await tick(); await tick();
    expect(applied.length).toBeGreaterThan(10);
    expect(mirror!.version).toBe(e.s.version);
    expect(mirror!.players.map(p => p.cash)).toEqual(e.s.players.map(p => p.cash));
    // a guest cannot act for the host's seat
    const before = applied.length;
    await guest.send({ type: 'endTurn', playerId: 'p1' }); await tick(); await tick();
    expect(applied.length).toBe(before);
    // emotes
    const got: string[] = [];
    host.onEmote((by, em) => got.push(`${by}:${em}`));
    guest.emote('🎉'); guest.emote('not-an-emote');
    await tick(); await tick();
    expect(got).toEqual(['uidG:🎉']);
    await host.leave();
    await tick();
    expect(hub.read(`rooms/${host.code}`)).toBeNull();
    setBoard('classic');
  });
  it('packs long histories down', () => {
    const e = GameEngine.create({ mode: 'single', players: players(3) });
    autoplay(e, 3000);
    const p = JSON.parse(packState(e.s, []).json);
    expect(p.transactions.length).toBeLessThanOrEqual(150);
    expect(p.log.length).toBeLessThanOrEqual(80);
  });
});
