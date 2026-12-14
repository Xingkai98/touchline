/**
 * Self-contained fixture builder for engine tests. Kept independent of
 * `src/game/data.ts` so engine tests do not depend on world generation.
 */
import type {
  Attributes,
  Club,
  ClubColors,
  FormationId,
  MatchConfig,
  Player,
  Position,
  Tactics,
  TeamSetup,
  TeamSide,
} from '../src/game/types';
import { DEFAULT_TACTICS, FORMATION_IDS } from '../src/game/constants';
import { getFormation } from '../src/game/formations';
import { calcOverall, makeAttributes } from '../src/game/rating';
import { createRng, hashString } from '../src/game/rng';

const SURNAMES = ['陈', '林', '王', '李', '张', '刘', '赵', '周', '吴', '徐', '孙', '马', '朱', '胡', '郭', '何', '高', '罗', '郑', '梁'];
const GIVEN = ['昊', '宇', '轩', '然', '泽', '凯', '铭', '浩', '辰', '睿', '航', '博', '文', '杰', '锐', '晨', '阳', '帆', '远', '宁'];

const COLORS: ClubColors = {
  primary: '#2357e8',
  secondary: '#f4f1e6',
  accent: '#67e8f9',
  text: '#ffffff',
  shorts: '#f4f1e6',
  socks: '#2357e8',
  gk: '#ff7a45',
};

function makeClub(id: string, name: string, code: string, formation: FormationId, tactics: Tactics): Club {
  return {
    id,
    name,
    englishName: `${code} FC`,
    shortName: name,
    code,
    city: '测试城',
    stadium: '测试球场',
    capacity: 30000,
    emblemChar: '测',
    colors: { ...COLORS },
    pattern: 'solid',
    reputation: 3,
    targetRank: 6,
    expectationLabel: '中游',
    budget: 1000,
    wageBudget: 1000,
    boardConfidence: 60,
    fanMood: 60,
    formation,
    tactics: { ...tactics },
    difficulty: 3,
    tagline: 'test',
  };
}

const BENCH_POSITIONS: Position[] = ['GK', 'CB', 'LB', 'DM', 'CM', 'LW', 'ST'];

function makePlayer(
  rng: ReturnType<typeof createRng>,
  clubId: string,
  id: string,
  name: string,
  number: number,
  position: Position,
  strength: number,
): Player {
  const jitter = rng.range(-4, 4);
  const attrs: Attributes = makeAttributes(Math.max(35, Math.min(95, strength + jitter)), position);
  // Goalkeepers: make the shot-stopping / handling attributes matter.
  if (position === 'GK') {
    attrs.goalkeeping = Math.max(35, Math.min(98, Math.round(strength + rng.range(-3, 5))));
    attrs.composure = Math.round((attrs.composure + strength) / 2);
    attrs.decisions = Math.round((attrs.decisions + strength) / 2);
  } else {
    // Outfielders: a plausible spread of pace / physical / defending.
    attrs.pace = Math.max(35, Math.min(97, Math.round(attrs.pace + rng.range(-4, 4))));
    attrs.stamina = Math.max(35, Math.min(97, Math.round(attrs.stamina + rng.range(-3, 5))));
  }
  const ovr = calcOverall(position, attrs);
  return {
    id,
    clubId,
    name,
    number,
    position,
    age: Math.round(rng.range(21, 32)),
    nationality: '中国',
    height: Math.round(rng.range(172, 192)),
    foot: position === 'LB' || position === 'LW' ? 'L' : 'R',
    attrs,
    ovr,
    potential: Math.min(99, ovr + Math.round(rng.range(0, 6))),
    value: 500,
    wage: 100,
    contractYears: 2,
    morale: Math.round(rng.range(55, 80)),
    form: Math.round(rng.range(50, 80)),
    fitness: Math.round(rng.range(82, 97)),
    seasonStats: { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, cleanSheets: 0, saves: 0 },
    injuryWeeks: 0,
    suspension: 0,
    transferListed: false,
    isStar: false,
    avatarSeed: 1,
  };
}

export interface FixtureOptions {
  seed?: number;
  homeStrength?: number;
  awayStrength?: number;
  homeFormation?: FormationId;
  awayFormation?: FormationId;
  homeTactics?: Partial<Tactics>;
  awayTactics?: Partial<Tactics>;
  userSide?: TeamSide;
  homeName?: string;
  awayName?: string;
  attendance?: number;
}

export interface BuiltFixture {
  config: MatchConfig;
  homeIds: string[];
  awayIds: string[];
  homeBench: string[];
  awayBench: string[];
}

const NAME_POOL = (() => {
  const out: string[] = [];
  for (const s of SURNAMES) for (const g of GIVEN) out.push(s + g);
  return out;
})();

function buildSquad(
  rng: ReturnType<typeof createRng>,
  prefix: string,
  clubId: string,
  formation: FormationId,
  strength: number,
  nameOffset: number,
): { players: Player[]; starters: Record<string, string>; bench: string[]; slots: { id: string; position: Position }[] } {
  const slots = getFormation(formation).slots;
  const players: Player[] = [];
  const starters: Record<string, string> = {};
  let n = 1;
  slots.forEach((slot, i) => {
    const id = `${prefix}-s${i + 1}`;
    const name = NAME_POOL[(nameOffset + i * 7) % NAME_POOL.length];
    const p = makePlayer(rng, clubId, id, name, n++, slot.position, strength);
    players.push(p);
    starters[slot.id] = id;
  });
  const bench: string[] = [];
  BENCH_POSITIONS.forEach((position, i) => {
    const id = `${prefix}-b${i + 1}`;
    const name = NAME_POOL[(nameOffset + 50 + i * 11) % NAME_POOL.length];
    const p = makePlayer(rng, clubId, id, name, n++, position, strength - 3);
    players.push(p);
    bench.push(id);
  });
  return { players, starters, bench, slots };
}

function pickTactics(over: Partial<Tactics> | undefined, clubTactics: Tactics): Tactics {
  return { ...DEFAULT_TACTICS, ...clubTactics, ...(over ?? {}) };
}

export function buildFixture(opts: FixtureOptions = {}): BuiltFixture {
  const seed = opts.seed ?? 20270301;
  const homeFormation: FormationId = FORMATION_IDS.includes(opts.homeFormation ?? '4-3-3') ? (opts.homeFormation ?? '4-3-3') : '4-3-3';
  const awayFormation: FormationId = FORMATION_IDS.includes(opts.awayFormation ?? '4-2-3-1') ? (opts.awayFormation ?? '4-2-3-1') : '4-2-3-1';
  const homeStrength = opts.homeStrength ?? 76;
  const awayStrength = opts.awayStrength ?? 74;
  const rng = createRng(hashString(`fixture:${seed}`));

  const homeBaseTactics = pickTactics({ mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'standard', passing: 'mixed' }, DEFAULT_TACTICS);
  const awayBaseTactics = pickTactics({ mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'standard', passing: 'mixed' }, DEFAULT_TACTICS);
  const homeClub = makeClub('home-club', opts.homeName ?? '测试主队', 'HOM', homeFormation, homeBaseTactics);
  const awayClub = makeClub('away-club', opts.awayName ?? '测试客队', 'AWY', awayFormation, awayBaseTactics);

  const home = buildSquad(rng, 'h', homeClub.id, homeFormation, homeStrength, 0);
  const away = buildSquad(rng, 'a', awayClub.id, awayFormation, awayStrength, 3);

  const players: Record<string, Player> = {};
  for (const p of [...home.players, ...away.players]) players[p.id] = p;

  const homeSetup: TeamSetup = {
    formation: homeFormation,
    starters: home.starters,
    bench: home.bench,
    tactics: pickTactics(opts.homeTactics, homeBaseTactics),
  };
  const awaySetup: TeamSetup = {
    formation: awayFormation,
    starters: away.starters,
    bench: away.bench,
    tactics: pickTactics(opts.awayTactics, awayBaseTactics),
  };

  const config: MatchConfig = {
    fixtureId: `fixture-test-${seed}`,
    round: 1,
    seed: hashString(`match:${seed}`),
    userSide: opts.userSide ?? 'home',
    homeClub,
    awayClub,
    homeSetup,
    awaySetup,
    players,
    attendance: opts.attendance ?? 28500,
  };
  return {
    config,
    homeIds: home.players.map((p) => p.id),
    awayIds: away.players.map((p) => p.id),
    homeBench: home.bench,
    awayBench: away.bench,
  };
}

export function configFor(opts: FixtureOptions = {}): MatchConfig {
  return buildFixture(opts).config;
}
