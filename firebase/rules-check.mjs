// Rules checks for the tycoonTable RTDB block (leaderboard + room chat), run against the Firebase emulator.
// Needs Java 21+ and, in a scratch folder: npm i firebase-tools @firebase/rules-unit-testing firebase
// Put {"rules":{"tycoonTable": <block from tycoon-table.rules.json>}} in rules.json next to this file, then:
//   npx firebase emulators:exec --project demo-tt --only database "node rules-check.mjs"   (database emulator on port 9123)
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { ref, set, get, update, remove, query, orderByChild, limitToLast, push } from 'firebase/database';
const env = await initializeTestEnvironment({ projectId: 'demo-tt', database: { host: '127.0.0.1', port: 9123, rules: readFileSync('rules.json', 'utf8') } });
const A = env.authenticatedContext('uA').database(), B = env.authenticatedContext('uB').database(), anon = env.unauthenticatedContext().database();
const day = 'tycoonTable/leaderboard/daily/2026-12-16';
const row = (o = {}) => ({ name: 'Asha', worth: 2000, won: false, place: 2, rounds: 25, board: 'india', at: Date.now(), ...o });
let n = 0; const ok = async (p, m) => { await assertSucceeds(p); n++; console.log('ok  ', m); }; const no = async (p, m) => { await assertFails(p); n++; console.log('deny', m); };
await ok(set(ref(A, `${day}/uA`), row()), 'own row');
await no(set(ref(A, `${day}/uB`), row()), 'someone else\'s row');
await no(set(ref(anon, `${day}/uX`), row()), 'signed out');
await no(set(ref(A, `${day}/uA`), row({ worth: 1500 })), 'worse result');
await ok(set(ref(A, `${day}/uA`), row({ worth: 2600 })), 'better result');
await ok(set(ref(A, `${day}/uA/name`), 'Asha K'), 'rename');
await no(set(ref(A, `${day}/uA`), row({ worth: 9000, won: true, place: 3 })), 'win from 3rd place');
await ok(set(ref(A, `${day}/uA`), row({ worth: 100, won: true, place: 1 })), 'a win beats a loss');
await no(set(ref(A, `${day}/uA`), row({ worth: 99999, won: false, place: 2 })), 'loss after a win');
await no(set(ref(B, `${day}/uB`), row({ worth: 20000000 })), 'worth over cap');
await no(set(ref(B, `${day}/uB`), row({ name: 'me@x.com' })), 'e-mail as name');
await no(set(ref(B, `${day}/uB`), row({ name: 'x' })), 'name too short');
await no(set(ref(B, `${day}/uB`), row({ phone: '123' })), 'extra field');
await no(set(ref(B, `${day}/uB`), row({ at: Date.now() + 3600e3 })), 'future timestamp');
await no(set(ref(B, 'tycoonTable/leaderboard/daily/bad-date/uB'), row()), 'bad date key');
await ok(set(ref(B, `${day}/uB`), row({ name: 'Ben', worth: 3000 })), 'second player');
await ok(get(query(ref(B, day), orderByChild('worth'), limitToLast(10))), 'signed-in read with index');
await no(get(ref(anon, day)), 'signed-out read');
await ok(remove(ref(A, `${day}/uA`)), 'opt out removes own row');
await no(remove(ref(A, `${day}/uB`)), 'cannot remove others');
// chat
const room = 'tycoonTable/rooms/ABCDE';
await ok(set(ref(A, `${room}/meta`), { host: 'uA', status: 'lobby', created: 1, board: 'classic' }), 'room meta');
await ok(set(ref(A, `${room}/seats/uA`), { name: 'A', token: 'car', at: 1 }), 'host seat');
await ok(set(ref(B, `${room}/seats/uB`), { name: 'B', token: 'cat', at: 1 }), 'guest seat');
const k = push(ref(B, `${room}/chat`)).key;
await ok(set(ref(B, `${room}/chat/${k}`), { by: 'uB', t: 'hello', at: Date.now() }), 'seated guest chats');
await no(set(ref(B, `${room}/chat/x2`), { by: 'uA', t: 'spoof', at: Date.now() }), 'spoofed sender');
await no(set(ref(B, `${room}/chat/x3`), { by: 'uB', t: 'x'.repeat(121), at: Date.now() }), 'too long');
await no(set(ref(B, `${room}/chat/${k}`), { by: 'uB', t: 'edit', at: Date.now() }), 'edit existing message');
const C = env.authenticatedContext('uC').database();
await no(set(ref(C, `${room}/chat/x4`), { by: 'uC', t: 'hi', at: Date.now() }), 'not seated');
await no(remove(ref(B, `${room}/chat/${k}`)), 'guest deletes chat');
await ok(remove(ref(A, `${room}/chat/${k}`)), 'host trims chat');
console.log(`\n${n} rules checks passed`);
await env.cleanup();
process.exit(0);
