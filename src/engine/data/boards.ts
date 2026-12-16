// Board themes. Every board shares the same 40-space layout and economics (prices, rents, card effects),
// so the engine, AI and tests are unchanged; a theme only renames places, recolours the groups,
// rewrites the card texts and switches the currency. setBoard() swaps the live tables in place.
import type { Deck } from '../types';
import { CARD_BY_ID, DECK_TITLE } from './cards';
import { GROUPS, TILES } from './board';

export type BoardId = 'classic' | 'india';

export interface BoardTheme {
  id: BoardId;
  name: string;
  blurb: string;
  flag: string;
  currency: { symbol: string; locale: string };
  /** tile id → name */
  tiles: Record<number, string>;
  /** group id → [name, colour] */
  groups: Record<string, [string, string]>;
  decks: Record<Deck, string>;
  /** card id → text */
  cards: Record<string, string>;
  /** labels printed on the board */
  print: { start: string; salary: string; parking: [string, string]; parkingIcon: string; gotojail: [string, string]; chance: string; community: [string, string]; communityIcon: string; plaque: [string, string] };
  pot: string;
  centre: 'park' | 'rangoli';
}

const tileNames = () => Object.fromEntries(TILES.map(t => [t.id, t.name]));
const groupDefs = () => Object.fromEntries(GROUPS.map(g => [g.id, [g.name, g.color] as [string, string]]));
const cardTexts = () => Object.fromEntries(Object.values(CARD_BY_ID).map(c => [c.id, c.text]));

/** Snapshot of the original (classic) data, taken before any swap. */
const CLASSIC: BoardTheme = {
  id: 'classic', name: 'Classic City', flag: '🏙️', blurb: 'Harbour lanes to the Royal Marina, in dollars.',
  currency: { symbol: '$', locale: 'en-US' },
  tiles: tileNames(), groups: groupDefs(), decks: { ...DECK_TITLE }, cards: cardTexts(),
  print: { start: 'START', salary: 'COLLECT SALARY', parking: ['FREE', 'PARKING'], parkingIcon: '🚗', gotojail: ['GO TO', 'JAIL'], chance: 'CHANCE', community: ['COMMUNITY', 'CHEST'], communityIcon: '🧰', plaque: ['TYCOON', 'T  A  B  L  E'] },
  pot: 'Free Parking', centre: 'park',
};

const INDIA: BoardTheme = {
  id: 'india', name: 'Bharat Yatra', flag: '🇮🇳', blurb: 'Old bazaars to Malabar Hill, in rupees.',
  currency: { symbol: '₹', locale: 'en-IN' },
  tiles: {
    0: 'Start', 1: 'Chandni Chowk', 2: 'Mohalla Fund', 3: 'Laad Bazaar', 4: 'Income Tax', 5: 'Howrah Junction',
    6: 'Fort Kochi', 7: 'Kismat', 8: 'Panaji', 9: 'Puducherry', 10: 'Jail',
    11: 'Johari Bazaar', 12: 'State Power Board', 13: 'Hawa Mahal Road', 14: 'Amer Fort Road', 15: 'Chennai Central',
    16: 'Indiranagar', 17: 'Mohalla Fund', 18: 'Koramangala', 19: 'MG Road', 20: 'Chai Stop',
    21: 'Banjara Hills', 22: 'Kismat', 23: 'Jubilee Hills', 24: 'HITEC City', 25: 'Nagpur Junction',
    26: 'Mylapore', 27: 'T. Nagar', 28: 'Jal Board', 29: 'Besant Nagar', 30: 'Go to Jail',
    31: 'Hauz Khas', 32: 'Chanakyapuri', 33: 'Mohalla Fund', 34: 'Connaught Place', 35: 'Mumbai Central',
    36: 'Kismat', 37: 'Bandra Bandstand', 38: 'Toll Plaza', 39: 'Malabar Hill',
  },
  groups: {
    brown: ['Old Bazaars', '#7A4E9C'], sky: ['Coastal Towns', '#14A3A3'], pink: ['Pink City', '#E86A92'],
    orange: ['Garden City', '#6BAA2E'], red: ['Pearl City', '#3F7CD6'], yellow: ['Marina Coast', '#F2A007'],
    green: ['Capital Circle', '#D2452B'], navy: ['Island City', '#F26B1D'],
    rail: ['Rail Junctions', '#3A3A44'], utility: ['Civic Utilities', '#7A8590'],
  },
  decks: { chance: 'Kismat', community: 'Mohalla Fund' },
  cards: {
    c1: 'A fresh start! Go to Start and collect your salary.',
    c2: 'Tech summit at HITEC City. Advance there. If you pass Start, collect your salary.',
    c3: 'Wedding jewellery shopping at Johari Bazaar. Advance there. If you pass Start, collect your salary.',
    c4: 'Catch the next train! Advance to the nearest junction. If owned, pay the owner double fare.',
    c5: 'Tatkal ticket confirmed! Advance to the nearest junction. If owned, pay the owner double fare.',
    c6: 'The lights are back. Advance to the nearest utility. If owned, pay 10× your dice roll.',
    c7: 'Your fixed deposit pays interest. Collect ₹100.',
    c8: 'Bail bond. Keep this card until you need to leave Jail.',
    c9: 'Missed your auto-rickshaw stop. Go back three spaces.',
    c10: 'Caught jumping the ticket queue. Go directly to Jail. Do not pass Start.',
    c11: 'Monsoon leaks! Pay ₹25 per house and ₹100 per hotel.',
    c12: 'Traffic challan. Pay ₹15.',
    c13: 'A pilgrimage by train. Take a trip to Howrah Junction.',
    c14: 'House hunting with a sea view. Advance to Malabar Hill.',
    c15: 'You host the society Diwali party. Pay every player ₹25.',
    c16: 'Your startup gets funded. Collect ₹150.',
    c17: 'Green signals all the way. Move forward three spaces.',
    c18: 'Grab a cheap flight to any property of your choice.',
    c19: 'Advance tax is due. Pay ₹150.',
    m1: 'Griha pravesh blessings! Go to Start and collect your salary.',
    m2: 'Bank clerical error in your favour. Collect ₹200.',
    m3: 'Housing society maintenance. Pay ₹50.',
    m4: 'Mutual fund dividend. Collect ₹50.',
    m5: 'Bail bond. Keep this card until you need to leave Jail.',
    m6: 'Ticketless on the local train. Go directly to Jail. Do not pass Start.',
    m7: 'Your recurring deposit matures. Collect ₹100.',
    m8: 'It is your birthday! Every player sends you ₹10 for sweets.',
    m9: 'Grand shop opening! Collect ₹50 from every player.',
    m10: 'Hospital bill. Pay ₹100.',
    m11: 'Festival repaint: pay ₹40 per house and ₹115 per hotel.',
    m12: 'Water-tanker charges. Pay ₹100.',
    m13: 'Weekend tuition fees. Collect ₹25.',
    m14: 'A gift from your grandparents. Collect ₹100.',
    m15: 'Income-tax refund. Collect ₹20.',
    m16: 'You sponsor the gully cricket kit. Pay every player ₹25.',
    m17: 'Second prize in the rangoli contest. Collect ₹10.',
  },
  print: { start: 'START', salary: 'COLLECT SALARY', parking: ['CHAI', 'STOP'], parkingIcon: '☕', gotojail: ['GO TO', 'JAIL'], chance: 'KISMAT', community: ['MOHALLA', 'FUND'], communityIcon: '🪔', plaque: ['TYCOON', 'B H A R A T'] },
  pot: 'Chai Stop pot', centre: 'rangoli',
};

export const BOARDS: Record<BoardId, BoardTheme> = { classic: CLASSIC, india: INDIA };
export const BOARD_LIST = [CLASSIC, INDIA];

let current: BoardTheme = CLASSIC;
/** The theme the live tables currently hold. */
export const board = () => current;

/** Swap the live board tables (TILES, GROUPS, cards, deck titles) to a theme. */
export function setBoard(id: BoardId | undefined) {
  const th = BOARDS[id ?? 'classic'] ?? CLASSIC;
  if (th === current) return;
  current = th;
  for (const t of TILES) t.name = th.tiles[t.id] ?? CLASSIC.tiles[t.id];
  for (const g of GROUPS) { const [name, color] = th.groups[g.id] ?? CLASSIC.groups[g.id]; g.name = name; g.color = color; }
  for (const c of Object.values(CARD_BY_ID)) c.text = th.cards[c.id] ?? CLASSIC.cards[c.id];
  DECK_TITLE.chance = th.decks.chance; DECK_TITLE.community = th.decks.community;
}

/** Format an amount in the current board's currency. */
export const cash = (n: number) => `${current.currency.symbol}${Math.round(n).toLocaleString(current.currency.locale)}`;
