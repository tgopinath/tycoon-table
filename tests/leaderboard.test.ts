import { describe, expect, it } from 'vitest';
import { MemoryHub } from '../src/net/transport';
import { Room, cleanChat, CHAT_MAX } from '../src/net/room';
import { better, cleanNick, submitDaily, topDaily, removeMine } from '../src/net/leaderboard';

const tick = () => new Promise(r => setTimeout(r, 0));

describe('Shared daily leaderboard (in-memory backend)', () => {
  it('cleans nicknames: no links, e-mails or symbols', () => {
    expect(cleanNick('  Gopi   T ')).toBe('Gopi T');
    expect(cleanNick('a')).toBeNull();
    expect(cleanNick('me@mail.com')).toBeNull();
    expect(cleanNick('http://x')).toBeNull();
    expect(cleanNick('राज_99')).toBe('राज_99');
    expect(cleanNick('averyveryverylongname')).toBe('averyveryveryl');
  });
  it('a win beats a loss, otherwise higher net worth', () => {
    expect(better({ won: false, worth: 10 }, null)).toBe(true);
    expect(better({ won: true, worth: 1 }, { won: false, worth: 9000 })).toBe(true);
    expect(better({ won: false, worth: 9000 }, { won: true, worth: 1 })).toBe(false);
    expect(better({ won: false, worth: 200 }, { won: false, worth: 100 })).toBe(true);
    expect(better({ won: false, worth: 100 }, { won: false, worth: 100 })).toBe(false);
  });
  it('posts only improvements and ranks winners first', async () => {
    const hub = new MemoryHub();
    const a = hub.transport('uA'), b = hub.transport('uB'), c = hub.transport('uC');
    const day = '2026-12-16';
    expect(await submitDaily(a, day, 'Asha', 'india', { won: false, worth: 2400, rounds: 25, place: 2 })).toBe(true);
    expect(await submitDaily(a, day, 'Asha', 'india', { won: false, worth: 1800, rounds: 25, place: 3 })).toBe(false);
    expect(await submitDaily(b, day, 'Ben', 'india', { won: true, worth: 2100, rounds: 25, place: 1 })).toBe(true);
    expect(await submitDaily(c, day, 'x', 'india', { won: true, worth: 9999, rounds: 25, place: 1 })).toBe(false); // bad nickname
    expect(await submitDaily(c, day, 'Cy', 'india', { won: true, worth: 99_000_000, rounds: 25, place: 3 })).toBe(true);
    const c1 = hub.read(`leaderboard/daily/${day}/uC`) as { won: boolean; worth: number };
    expect(c1.won).toBe(false); // can't claim a win from 3rd place
    expect(c1.worth).toBe(10_000_000); // clamped
    const top = await topDaily(a, day);
    expect(top.map(r => [r.rank, r.name, r.me])).toEqual([[1, 'Ben', false], [2, 'Cy', false], [3, 'Asha', true]]);
    await removeMine(a, day);
    expect(hub.read(`leaderboard/daily/${day}/uA`)).toBeNull();
    expect(await topDaily(a, '2026-12-15')).toEqual([]);
  });
});

describe('Room chat', () => {
  it('cleans text and delivers to everyone in the room', async () => {
    expect(cleanChat('  hi\n\tthere  ')).toBe('hi there');
    expect(cleanChat('x'.repeat(500)).length).toBe(CHAT_MAX);
    const hub = new MemoryHub();
    const host = await Room.create(hub.transport('uH'), { name: 'Host', token: 'car' }, 'classic', {}, []);
    const guest = await Room.join(hub.transport('uG'), host.code, { name: 'Guest', token: 'cat' });
    host.watch(() => {}); guest.watch(() => {});
    const seenByHost: string[] = [], seenByGuest: string[] = [];
    host.onChat(m => seenByHost.push(`${m.by}:${m.t}`));
    guest.onChat(m => seenByGuest.push(`${m.by}:${m.t}`));
    guest.chat('  good luck!  ');
    host.chat('   ');
    await tick(); await tick();
    host.chat('you too');
    await tick(); await tick();
    expect(seenByHost).toEqual(['uG:good luck!', 'uH:you too']);
    expect(seenByGuest).toEqual(['uG:good luck!', 'uH:you too']);
  });
});
