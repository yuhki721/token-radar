// Valuation model for the token-radar board. Deterministic: no clock, no randomness, code-unit ordering only.
// The multiple used throughout is market cap / TVL (the snapshot carries market cap, not FDV).

export const MODEL_VERSION = 'radar-cat-1';
export const BOARD_SIZE = 200;
export const MIN_CATEGORY_N = 8;
export const SHRINK_K = 8;
export const UNCATEGORIZED = 'Uncategorized';
export const BOARD_MIN_ROWS = 100;
export const BOARD_MAX_ROWS = 4000;
export const STEPS_MIN = 3;
export const STEPS_MAX = 12;
export const STEP_MIN_CHARS = 20;
export const STEP_MAX_CHARS = 600;
export const FARM_STEP_COUNT = 6;

export const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
export const EXCLUDED_CATEGORIES: readonly string[] = ['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC'];
export const DERIVATIVE_WORDS = /\b(wrapped|staked|staking)\b/i;
export const EXCHANGE_PREFIXES: readonly string[] = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

// Age haircuts (whole days from listed_at to as_of)
export const AGE_YOUNG_DAYS = 180;
export const AGE_MID_DAYS = 365;
export const AGE_OLD_DAYS = 1095;
export const AGE_HAIRCUT_UNDER_180 = 0.7;
export const AGE_HAIRCUT_180_364 = 0.85;
export const AGE_HAIRCUT_365_1094 = 1.0;
export const AGE_HAIRCUT_1095_PLUS = 1.1;
export const AGE_HAIRCUT_UNKNOWN = 0.8;
// Stability haircuts (|change_7d|, percent)
export const STABILITY_HAIRCUT_NULL = 0.9;
export const STABILITY_HAIRCUT_LE_5 = 1.0;
export const STABILITY_HAIRCUT_LE_20 = 0.9;
export const STABILITY_HAIRCUT_LE_50 = 0.8;
export const STABILITY_HAIRCUT_OVER_50 = 0.65;
// Concentration haircuts (chain count)
export const CONCENTRATION_HAIRCUT_1 = 0.9;
export const CONCENTRATION_HAIRCUT_2_3 = 1.0;
export const CONCENTRATION_HAIRCUT_4_PLUS = 1.05;

// Farm plan constants
export const HOLD_DAYS_UNDER_180 = 60;
export const HOLD_DAYS_UNDER_365 = 45;
export const HOLD_DAYS_OTHER = 30;
export const HOLD_DAYS_UNKNOWN = 45;
export const TVL_BAND_LOW_USD = 100_000_000;
export const TVL_BAND_HIGH_USD = 1_000_000_000;

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Dist { n: number; q25: number; median: number; q75: number; p99: number }

export interface Basis {
  category: string;
  comparables: number;
  multiple_median: number;
  multiple_q25: number;
  multiple_q75: number;
  multiple_used: number;
  multiple_cap: number;
  haircuts: { age: number; stability: number; concentration: number };
}

export interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  basis: Basis;
  farm_steps: string[];
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const round4 = (x: number): number => Number(x.toFixed(4));

function strOrNull(o: Record<string, unknown>, k: string, where: string): string | null {
  const v = o[k];
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') throw new Error(`${where}: "${k}" must be a string or null`);
  return v;
}

function parseDay(s: string, where: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m === null) throw new Error(`${where}: "${s}" is not a YYYY-MM-DD date`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

export function parseSnapshot(input: unknown): Snapshot {
  if (!isObj(input)) throw new Error('snapshot: top level must be an object');
  const as_of = input.as_of;
  if (typeof as_of !== 'string') throw new Error('snapshot: "as_of" must be a string');
  parseDay(as_of, 'snapshot.as_of');
  if (typeof input.source !== 'string') throw new Error('snapshot: "source" must be a string');
  if (!isNum(input.floor_usd) || input.floor_usd < 0) throw new Error('snapshot: "floor_usd" must be a non-negative number');
  if (!Array.isArray(input.protocols)) throw new Error('snapshot: "protocols" must be an array');
  if (!Array.isArray(input.watchlist)) throw new Error('snapshot: "watchlist" must be an array');
  const seen = new Set<string>();
  const protocols: Protocol[] = input.protocols.map((p: unknown, i: number) => {
    const where = `snapshot.protocols[${i}]`;
    if (!isObj(p)) throw new Error(`${where}: must be an object`);
    if (typeof p.slug !== 'string' || p.slug === '') throw new Error(`${where}: "slug" must be a non-empty string`);
    if (seen.has(p.slug)) throw new Error(`${where}: duplicate slug "${p.slug}"`);
    seen.add(p.slug);
    if (typeof p.name !== 'string') throw new Error(`${where}: "name" must be a string`);
    if (!Array.isArray(p.chains) || p.chains.some((c: unknown) => typeof c !== 'string')) throw new Error(`${where}: "chains" must be an array of strings`);
    if (!isNum(p.tvl_usd) || p.tvl_usd < 0) throw new Error(`${where}: "tvl_usd" must be a non-negative number`);
    if (p.change_7d !== null && p.change_7d !== undefined && !isNum(p.change_7d)) throw new Error(`${where}: "change_7d" must be a number or null`);
    if (p.mcap_usd !== null && p.mcap_usd !== undefined && !isNum(p.mcap_usd)) throw new Error(`${where}: "mcap_usd" must be a number or null`);
    const listed_at = strOrNull(p, 'listed_at', where);
    if (listed_at !== null) parseDay(listed_at, `${where}.listed_at`);
    return {
      slug: p.slug,
      name: p.name,
      category: strOrNull(p, 'category', where),
      chains: p.chains as string[],
      tvl_usd: p.tvl_usd,
      change_7d: (p.change_7d ?? null) as number | null,
      mcap_usd: (p.mcap_usd ?? null) as number | null,
      listed_at,
      gecko_id: strOrNull(p, 'gecko_id', where),
      symbol: strOrNull(p, 'symbol', where),
    };
  });
  const watchlist: string[] = input.watchlist.map((w: unknown, i: number) => {
    if (typeof w !== 'string') throw new Error(`snapshot.watchlist[${i}]: must be a string`);
    if (!seen.has(w)) throw new Error(`snapshot.watchlist[${i}]: slug "${w}" is not in protocols`);
    return w;
  });
  return { as_of, source: input.source, floor_usd: input.floor_usd, protocols, watchlist };
}

export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new Error('quantile: empty sample');
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function distOf(multiples: number[]): Dist {
  const s = multiples.slice().sort((a, b) => a - b);
  return { n: s.length, q25: quantile(s, 0.25), median: quantile(s, 0.5), q75: quantile(s, 0.75), p99: quantile(s, 0.99) };
}

export const categoryOf = (p: Protocol): string => p.category ?? UNCATEGORIZED;

export function isRankable(p: Protocol): boolean {
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) return false;
  if (p.category === 'CEX') return false;
  if (VERSION_MARKER.test(p.name)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.includes(p.category)) return false;
  if (DERIVATIVE_WORDS.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (EXCHANGE_PREFIXES.some((x) => lower.startsWith(x))) return false;
  return true;
}

export function ageDays(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  return Math.max(0, Math.floor(parseDay(asOf, 'as_of') - parseDay(listedAt, 'listed_at')));
}

export function ageHaircut(age: number | null): number {
  if (age === null) return AGE_HAIRCUT_UNKNOWN;
  if (age < AGE_YOUNG_DAYS) return AGE_HAIRCUT_UNDER_180;
  if (age < AGE_MID_DAYS) return AGE_HAIRCUT_180_364;
  if (age < AGE_OLD_DAYS) return AGE_HAIRCUT_365_1094;
  return AGE_HAIRCUT_1095_PLUS;
}

export function stabilityHaircut(change: number | null): number {
  if (change === null) return STABILITY_HAIRCUT_NULL;
  const a = Math.abs(change);
  if (a <= 5) return STABILITY_HAIRCUT_LE_5;
  if (a <= 20) return STABILITY_HAIRCUT_LE_20;
  if (a <= 50) return STABILITY_HAIRCUT_LE_50;
  return STABILITY_HAIRCUT_OVER_50;
}

export function concentrationHaircut(chains: number): number {
  if (chains <= 1) return CONCENTRATION_HAIRCUT_1;
  if (chains <= 3) return CONCENTRATION_HAIRCUT_2_3;
  return CONCENTRATION_HAIRCUT_4_PLUS;
}

// ------------------------------------------------------------ farm plan

type Family = 'lending' | 'dex' | 'yield' | 'generic';

export function familyOf(category: string): Family {
  const c = category.toLowerCase();
  if (/lending|borrow|cdp|collateral|credit|leveraged|loan|margin/.test(c)) return 'lending';
  if (/dex|liquidity|amm|swap|exchange/.test(c)) return 'dex';
  if (/yield|vault|farm|aggregator|strateg|index|curator|restak|staking/.test(c)) return 'yield';
  return 'generic';
}

export function tvlBand(tvl: number): string {
  if (tvl < TVL_BAND_LOW_USD) return 'under $100M';
  if (tvl <= TVL_BAND_HIGH_USD) return '$100M-$1B';
  return 'over $1B';
}

export function holdDays(age: number | null): number {
  if (age === null) return HOLD_DAYS_UNKNOWN;
  if (age < AGE_YOUNG_DAYS) return HOLD_DAYS_UNDER_180;
  if (age < AGE_MID_DAYS) return HOLD_DAYS_UNDER_365;
  return HOLD_DAYS_OTHER;
}

export function farmSteps(p: Protocol, age: number | null): string[] {
  const name = p.name;
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const band = tvlBand(p.tvl_usd);
  const days = holdDays(age);
  const family = familyOf(categoryOf(p));
  const ageNote = age === null
    ? 'The snapshot has no listing date for this protocol, so a middle-length hold is used.'
    : 'This hold length follows the protocol age in the snapshot: younger protocols get longer holds.';

  const s1 = `Set up a dedicated wallet for ${name} and fund it on ${chain} with only an amount you can afford to lose. Keep it separate from your main holdings.`;
  const core: Record<Family, string> = {
    lending: `Supply collateral to ${name} on ${chain}, borrow only a small amount against it and keep the loan-to-value conservative. TVL is in the ${band} band, so check liquidation settings before sizing.`,
    dex: `Add liquidity to a major pool on ${name} on ${chain}, preferring a pair you are happy to hold either side of. TVL is in the ${band} band, so check pool depth before sizing.`,
    yield: `Deposit into a vault or strategy on ${name} on ${chain} and note the deposit asset and any lock terms. TVL is in the ${band} band, so read the strategy description before sizing.`,
    generic: `Use the core product of ${name} on ${chain} the way a normal user would, starting with a small transaction. TVL is in the ${band} band, so keep your size modest.`,
  };
  const s3 = `Once a week, make one small qualifying action on ${name} (a swap, deposit, repayment or reward claim, whichever fits the product). Repeat it on the same day each week.`;
  const s4 = `Hold the position for at least ${days} days before unwinding. ${ageNote}`;
  const s5 = `Watch only ${name}'s official announcement channels (its website, official docs and verified social accounts) for a points or token announcement. The snapshot has no data on rewards or timing, so confirm everything in the official announcement.`;
  const s6 = `Keep a farm log of each transaction, date and amount on ${chain}, then unwind safely at the end by withdrawing, repaying any loan and moving funds back to your main wallet.`;
  return [s1, core[family], s3, s4, s5, s6];
}

// ------------------------------------------------------------ board

export function buildBoard(snap: Snapshot): Row[] {
  const comparables = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  if (comparables.length === 0) throw new Error('snapshot has no comparables (protocols with a token and positive TVL)');
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of comparables) {
    const m = (p.mcap_usd as number) / p.tvl_usd;
    all.push(m);
    const c = categoryOf(p);
    const arr = byCat.get(c);
    if (arr === undefined) byCat.set(c, [m]); else arr.push(m);
  }
  const global = distOf(all);
  const dists = new Map<string, Dist>();
  for (const c of Array.from(byCat.keys()).sort(byCodeUnit)) dists.set(c, distOf(byCat.get(c)!));

  const bySlug = new Map<string, Protocol>();
  for (const p of snap.protocols) bySlug.set(p.slug, p);
  const chosen: Protocol[] = [];
  const taken = new Set<string>();
  for (const w of snap.watchlist) {
    if (taken.has(w)) continue;
    taken.add(w);
    chosen.push(bySlug.get(w)!);
  }
  const pool = snap.protocols
    .filter((p) => !taken.has(p.slug) && isRankable(p) && p.tvl_usd < snap.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || byCodeUnit(a.slug, b.slug));
  for (const p of pool) {
    if (chosen.length >= BOARD_SIZE) break;
    chosen.push(p);
  }

  const rows: Row[] = chosen.map((p) => {
    const cat = categoryOf(p);
    const d = dists.get(cat);
    const n = d === undefined ? 0 : d.n;
    const own = d !== undefined && n >= MIN_CATEGORY_N;
    const w = n / (n + SHRINK_K);
    const shrink = (c: number, g: number): number => (own ? c * w + g * (1 - w) : g);
    const median = own ? d.median : global.median;
    const q25 = shrink(own ? d.q25 : 0, global.q25);
    const q75 = shrink(own ? d.q75 : 0, global.q75);
    const used = shrink(own ? d.median : 0, global.median);
    const cap = own ? d.p99 : global.p99;
    const age = ageDays(p.listed_at, snap.as_of);
    const hAge = ageHaircut(age);
    const hStab = stabilityHaircut(p.change_7d);
    const hConc = concentrationHaircut(p.chains.length);
    const h = hAge * hStab * hConc;
    const eff = Math.min(used, cap);
    const implied = Math.max(1, Math.round(p.tvl_usd * eff * h));
    const low = Math.min(implied, Math.max(1, Math.round(p.tvl_usd * q25 * h)));
    const high = Math.max(implied, Math.max(1, Math.round(p.tvl_usd * q75 * h)));
    return {
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: cat,
      chains: p.chains.slice(),
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: age,
      implied_value_usd: implied,
      implied_low_usd: low,
      implied_high_usd: high,
      basis: {
        category: cat,
        comparables: n,
        multiple_median: round4(median),
        multiple_q25: round4(q25),
        multiple_q75: round4(q75),
        multiple_used: round4(used),
        multiple_cap: round4(cap),
        haircuts: { age: hAge, stability: hStab, concentration: hConc },
      },
      farm_steps: farmSteps(p, age),
    };
  });
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || byCodeUnit(a.slug, b.slug));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

export function boardIssue(board: Row[], snapshot: Snapshot): string | null {
  if (!Array.isArray(board)) return 'board is not an array';
  if (board.length < BOARD_MIN_ROWS || board.length > BOARD_MAX_ROWS) return `board has ${board.length} rows, need ${BOARD_MIN_ROWS}-${BOARD_MAX_ROWS}`;
  const slugs = new Set(board.map((r) => r.slug));
  for (const w of snapshot.watchlist) if (!slugs.has(w)) return `watchlist slug "${w}" is missing from the board`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i} (${r.slug}) has rank ${r.rank}, expected ${i + 1}`;
    const v = r.implied_value_usd;
    if (!Number.isSafeInteger(v) || v <= 0) return `row ${r.slug} implied value ${String(v)} is not a positive safe integer`;
    if (i > 0 && v > board[i - 1]!.implied_value_usd) return `row ${r.slug} implied value rises above the previous row`;
    const steps = r.farm_steps;
    if (!Array.isArray(steps) || steps.length < STEPS_MIN || steps.length > STEPS_MAX) return `row ${r.slug} has an invalid number of farm steps`;
    for (const s of steps) {
      if (typeof s !== 'string' || s.length < STEP_MIN_CHARS || s.length > STEP_MAX_CHARS) return `row ${r.slug} has a farm step outside ${STEP_MIN_CHARS}-${STEP_MAX_CHARS} characters`;
    }
  }
  return null;
}
