import type {
  AttrKey,
  Attributes,
  Club,
  ClubColors,
  CrestPattern,
  FormationId,
  Player,
  Position,
  Tactics,
} from './types';
import { ATTR_KEYS, DEFAULT_TACTICS, FREE_AGENT_CLUB_ID, MENTALITY_OPTIONS } from './constants';
import { calcOverall, POSITION_WEIGHTS } from './rating';
import { createRng, type Rng } from './rng';

// ─────────────────────────────────────────────────────────────────────────────
// Club identities — entirely fictional, inspired by a Chinese top-flight league.
// ─────────────────────────────────────────────────────────────────────────────

export interface ClubDef {
  id: string;
  name: string;
  shortName: string;
  englishName: string;
  code: string;
  city: string;
  stadium: string;
  capacity: number;
  emblemChar: string;
  colors: ClubColors;
  pattern: CrestPattern;
  reputation: number;
  targetRank: number;
  expectationLabel: string;
  budget: number;
  wageBudget: number;
  formation: FormationId;
  tactics: Tactics;
  difficulty: 1 | 2 | 3 | 4 | 5;
  tagline: string;
  /** Target average OVR for the best XI. */
  strength: number;
  formationStyle: string;
}

const T = (over: Partial<Tactics>): Tactics => ({ ...DEFAULT_TACTICS, ...over });

export const CLUB_DEFS: ClubDef[] = [
  {
    id: 'shv',
    name: '上海远洋',
    shortName: '上海远洋',
    englishName: 'Shanghai Voyagers',
    code: 'SHV',
    city: '上海',
    stadium: '远洋体育场',
    capacity: 45000,
    emblemChar: '沪',
    colors: { primary: '#2357e8', secondary: '#f4f1e6', accent: '#67e8f9', text: '#ffffff', shorts: '#f4f1e6', socks: '#2357e8', gk: '#ff7a45' },
    pattern: 'stripes',
    reputation: 5,
    targetRank: 1,
    expectationLabel: '赢得联赛冠军',
    budget: 9000,
    wageBudget: 5200,
    formation: '4-3-3',
    tactics: T({ mentality: 'positive', pressing: 'high', tempo: 'fast', width: 'wide', line: 'high', passing: 'mixed' }),
    difficulty: 2,
    tagline: '海派足球的旗帜，阵容厚度冠绝联赛。',
    strength: 85,
    formationStyle: '高位压迫 · 4-3-3',
  },
  {
    id: 'bji',
    name: '北京御林',
    shortName: '北京御林',
    englishName: 'Beijing Imperials',
    code: 'BJI',
    city: '北京',
    stadium: '御林球场',
    capacity: 52000,
    emblemChar: '京',
    colors: { primary: '#c81e2b', secondary: '#f2c14e', accent: '#ffe08a', text: '#fff8e7', shorts: '#f4f0e6', socks: '#c81e2b', gk: '#4ade80' },
    pattern: 'sash',
    reputation: 5,
    targetRank: 1,
    expectationLabel: '赢得联赛冠军',
    budget: 8500,
    wageBudget: 5000,
    formation: '4-2-3-1',
    tactics: T({ mentality: 'positive', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'standard', passing: 'short' }),
    difficulty: 2,
    tagline: '御林军坐镇京城，冠军是唯一标准。',
    strength: 84,
    formationStyle: '控球推进 · 4-2-3-1',
  },
  {
    id: 'gzl',
    name: '广州南狮',
    shortName: '广州南狮',
    englishName: 'Guangzhou Lions',
    code: 'GZL',
    city: '广州',
    stadium: '南狮大球场',
    capacity: 48000,
    emblemChar: '穗',
    colors: { primary: '#e23b3b', secondary: '#f7f2e7', accent: '#ffd166', text: '#ffffff', shorts: '#f7f2e7', socks: '#e23b3b', gk: '#3b82f6' },
    pattern: 'halves',
    reputation: 4.5,
    targetRank: 3,
    expectationLabel: '锁定亚冠资格',
    budget: 6500,
    wageBudget: 4200,
    formation: '4-3-3',
    tactics: T({ mentality: 'positive', pressing: 'high', tempo: 'fast', width: 'normal', line: 'high', passing: 'mixed' }),
    difficulty: 3,
    tagline: '南派技术流，边路速度是他们的名片。',
    strength: 82,
    formationStyle: '快速转换 · 4-3-3',
  },
  {
    id: 'cdp',
    name: '成都熊猫',
    shortName: '成都熊猫',
    englishName: 'Chengdu Pandas',
    code: 'CDP',
    city: '成都',
    stadium: '熊猫体育中心',
    capacity: 40000,
    emblemChar: '蓉',
    colors: { primary: '#178a4c', secondary: '#f3f0e5', accent: '#f6d365', text: '#ffffff', shorts: '#f3f0e5', socks: '#178a4c', gk: '#f97316' },
    pattern: 'hoops',
    reputation: 4,
    targetRank: 4,
    expectationLabel: '锁定亚冠资格',
    budget: 5200,
    wageBudget: 3600,
    formation: '4-2-3-1',
    tactics: T({ mentality: 'positive', pressing: 'high', tempo: 'fast', width: 'wide', line: 'high', passing: 'mixed' }),
    difficulty: 3,
    tagline: '凤凰山下的黄色风暴，主场气氛令人生畏。',
    strength: 80,
    formationStyle: '高位逼抢 · 4-2-3-1',
  },
  {
    id: 'whr',
    name: '武汉江城',
    shortName: '武汉江城',
    englishName: 'Wuhan Rivers',
    code: 'WHR',
    city: '武汉',
    stadium: '江城体育场',
    capacity: 36000,
    emblemChar: '汉',
    colors: { primary: '#f26b1d', secondary: '#10233f', accent: '#ffd166', text: '#ffffff', shorts: '#10233f', socks: '#f26b1d', gk: '#22d3ee' },
    pattern: 'solid',
    reputation: 3.5,
    targetRank: 5,
    expectationLabel: '争取前六',
    budget: 3600,
    wageBudget: 2900,
    formation: '4-4-2',
    tactics: T({ mentality: 'balanced', pressing: 'mid', tempo: 'fast', width: 'normal', line: 'standard', passing: 'direct' }),
    difficulty: 4,
    tagline: '两翼齐飞的橙色军团，敢打敢拼。',
    strength: 78,
    formationStyle: '两翼齐飞 · 4-4-2',
  },
  {
    id: 'jns',
    name: '济南泉城',
    shortName: '济南泉城',
    englishName: 'Jinan Springs',
    code: 'JNS',
    city: '济南',
    stadium: '泉城体育场',
    capacity: 38000,
    emblemChar: '泉',
    colors: { primary: '#f2b632', secondary: '#1d4ed8', accent: '#fff7e0', text: '#12203a', shorts: '#1d4ed8', socks: '#f2b632', gk: '#f43f5e' },
    pattern: 'stripes',
    reputation: 3.5,
    targetRank: 6,
    expectationLabel: '争取前六',
    budget: 3400,
    wageBudget: 2800,
    formation: '4-3-3',
    tactics: T({ mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'wide', line: 'standard', passing: 'mixed' }),
    difficulty: 4,
    tagline: '泉城子弟兵，冲击力十足的青年军。',
    strength: 77,
    formationStyle: '均衡推进 · 4-3-3',
  },
  {
    id: 'tjs',
    name: '天津海河',
    shortName: '天津海河',
    englishName: 'Tianjin Seaways',
    code: 'TJS',
    city: '天津',
    stadium: '海河球场',
    capacity: 34000,
    emblemChar: '津',
    colors: { primary: '#0f6f8c', secondary: '#f4f1e6', accent: '#67e8f9', text: '#ffffff', shorts: '#f4f1e6', socks: '#0f6f8c', gk: '#f472b6' },
    pattern: 'hoops',
    reputation: 3,
    targetRank: 7,
    expectationLabel: '稳居中游',
    budget: 2800,
    wageBudget: 2400,
    formation: '4-2-3-1',
    tactics: T({ mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'standard', passing: 'short' }),
    difficulty: 4,
    tagline: '海河之畔的硬骨头，主场从不轻易缴械。',
    strength: 75,
    formationStyle: '稳守控球 · 4-2-3-1',
  },
  {
    id: 'hzm',
    name: '杭州西湖',
    shortName: '杭州西湖',
    englishName: 'Hangzhou Mist',
    code: 'HZM',
    city: '杭州',
    stadium: '西湖体育场',
    capacity: 32000,
    emblemChar: '杭',
    colors: { primary: '#0f9b8e', secondary: '#f4f1e6', accent: '#ffd6a5', text: '#ffffff', shorts: '#0b3b36', socks: '#0f9b8e', gk: '#f472b6' },
    pattern: 'sash',
    reputation: 3,
    targetRank: 8,
    expectationLabel: '稳居中游',
    budget: 2600,
    wageBudget: 2300,
    formation: '3-5-2',
    tactics: T({ mentality: 'balanced', pressing: 'mid', tempo: 'normal', width: 'wide', line: 'standard', passing: 'short' }),
    difficulty: 4,
    tagline: '三中卫体系下的技术流，踢法赏心悦目。',
    strength: 74,
    formationStyle: '三中卫控球 · 3-5-2',
  },
  {
    id: 'njp',
    name: '南京金陵',
    shortName: '南京金陵',
    englishName: 'Nanjing Phoenix',
    code: 'NJP',
    city: '南京',
    stadium: '金陵体育场',
    capacity: 30000,
    emblemChar: '宁',
    colors: { primary: '#7a1f3d', secondary: '#e9c46a', accent: '#f4a261', text: '#fff6e8', shorts: '#f4f0e6', socks: '#7a1f3d', gk: '#34d399' },
    pattern: 'halves',
    reputation: 2.5,
    targetRank: 9,
    expectationLabel: '稳居中游',
    budget: 2200,
    wageBudget: 2100,
    formation: '4-4-2',
    tactics: T({ mentality: 'cautious', pressing: 'mid', tempo: 'normal', width: 'normal', line: 'standard', passing: 'direct' }),
    difficulty: 4,
    tagline: '酒红与金色的老派球会，讲究纪律与韧性。',
    strength: 73,
    formationStyle: '稳守反击 · 4-4-2',
  },
  {
    id: 'sza',
    name: '深圳鹏城',
    shortName: '深圳鹏城',
    englishName: 'Shenzhen Aviators',
    code: 'SZA',
    city: '深圳',
    stadium: '鹏城体育中心',
    capacity: 33000,
    emblemChar: '深',
    colors: { primary: '#38bdf8', secondary: '#0b1f3a', accent: '#f8fafc', text: '#062033', shorts: '#0b1f3a', socks: '#38bdf8', gk: '#f59e0b' },
    pattern: 'solid',
    reputation: 2.5,
    targetRank: 10,
    expectationLabel: '稳居中游',
    budget: 2400,
    wageBudget: 2200,
    formation: '4-3-3',
    tactics: T({ mentality: 'cautious', pressing: 'mid', tempo: 'fast', width: 'wide', line: 'standard', passing: 'direct' }),
    difficulty: 4,
    tagline: '年轻、快速、无畏——鹏城足球正在起飞。',
    strength: 72,
    formationStyle: '青春风暴 · 4-3-3',
  },
  {
    id: 'qdb',
    name: '青岛海风',
    shortName: '青岛海风',
    englishName: 'Qingdao Breeze',
    code: 'QDB',
    city: '青岛',
    stadium: '海风球场',
    capacity: 28000,
    emblemChar: '青',
    colors: { primary: '#f4f1e6', secondary: '#1e3a8a', accent: '#38bdf8', text: '#10214d', shorts: '#1e3a8a', socks: '#f4f1e6', gk: '#fb7185' },
    pattern: 'sash',
    reputation: 2,
    targetRank: 11,
    expectationLabel: '完成保级',
    budget: 1400,
    wageBudget: 1600,
    formation: '5-3-2',
    tactics: T({ mentality: 'defensive', pressing: 'low', tempo: 'fast', width: 'narrow', line: 'deep', passing: 'direct' }),
    difficulty: 5,
    tagline: '海风劲吹，五后卫铁桶阵是他们活下去的方式。',
    strength: 70,
    formationStyle: '铁桶反击 · 5-3-2',
  },
  {
    id: 'xac',
    name: '西安长安',
    shortName: '西安长安',
    englishName: "Xi'an Changan",
    code: 'XAC',
    city: '西安',
    stadium: '长安体育场',
    capacity: 30000,
    emblemChar: '安',
    colors: { primary: '#1c1c1c', secondary: '#f4f1e6', accent: '#f5b82e', text: '#f5b82e', shorts: '#1c1c1c', socks: '#f5b82e', gk: '#22d3ee' },
    pattern: 'solid',
    reputation: 2,
    targetRank: 12,
    expectationLabel: '完成保级',
    budget: 1600,
    wageBudget: 1700,
    formation: '4-1-4-1',
    tactics: T({ mentality: 'cautious', pressing: 'low', tempo: 'normal', width: 'normal', line: 'deep', passing: 'mixed' }),
    difficulty: 5,
    tagline: '古城新军，黑金战袍下藏着一颗不服输的心。',
    strength: 69,
    formationStyle: '紧凑防守 · 4-1-4-1',
  },
];

export const CLUB_IDS = CLUB_DEFS.map((c) => c.id);

// ─────────────────────────────────────────────────────────────────────────────
// Name pools
// ─────────────────────────────────────────────────────────────────────────────

const CN_SURNAMES = (
  '王 李 张 刘 陈 杨 黄 赵 吴 周 徐 孙 马 朱 胡 郭 何 高 林 罗 郑 梁 谢 宋 唐 许 韩 冯 邓 曹 彭 曾 肖 田 董 袁 潘 于 蒋 蔡 余 杜 叶 程 苏 魏 吕 丁 任 沈 姚 卢 姜 崔 钟 谭 陆 汪 范 金 石 廖 贾 夏 韦 付 方 白 邹 孟 熊 秦 邱 江 尹 薛 闫 段 雷 侯 龙 史 陶 黎 贺 顾 毛 郝 龚 邵 万 钱 严 覃 武 戴 莫 孔 向 汤'
).split(' ');

const CN_GIVEN = (
  '宇航 子轩 明远 俊杰 浩然 承泽 嘉树 一鸣 思远 景行 云天 星野 致远 凌风 卓然 修远 书豪 梓豪 晨阳 皓宇 睿霖 煜城 凯文 铭泽 子墨 奕辰 牧野 知远 望舒 予安 沐阳 清野 亦航 明轩 昊然 嘉良 启铭 振宇 兴宇 文博 世杰 子健 嘉伟 志强 海涛 宇航 天佑 俊驰 承恩 博文 远航 昊 锐 杰 航 辰 泽 昊 宇 博 文 浩 然 哲 睿 凯 铭 翔 阳 帆 岩 骐 骁 峥 皓 铭 越 宸 朗 翌 楷 澈 屹 霖 帆 野 驰 衡 谦 奕 烁 朗 谦'
).split(' ');

const FOREIGN_POOLS: Record<string, { first: string[]; last: string[] }> = {
  巴西: {
    first: ['马特乌斯', '卢卡斯', '加布里埃尔', '若昂', '拉斐尔', '布鲁诺', '蒂亚戈', '维托尔', '安德烈', '费利佩', '罗德里戈', '埃德森'],
    last: ['席尔瓦', '科斯塔', '罗萨', '桑托斯', '阿尔维斯', '莫拉', '佩雷拉', '奥利维拉', '费雷拉', '戈麦斯', '里贝罗', '巴博萨'],
  },
  阿根廷: {
    first: ['马蒂亚斯', '圣地亚哥', '尼古拉斯', '托马斯', '华金', '埃米利亚诺', '阿古斯丁', '弗兰科'],
    last: ['罗哈斯', '维加', '佩雷拉', '阿吉雷', '莫利纳', '索萨', '卡布雷拉', '多明格斯'],
  },
  塞尔维亚: {
    first: ['伊万', '马尔科', '斯特凡', '杜尚', '尼古拉', '亚历山大', '卢卡', '菲利普'],
    last: ['彼得罗维奇', '约万诺维奇', '米洛维奇', '拉多瓦诺维奇', '科斯蒂奇', '帕夫洛维奇', '斯托伊科维奇', '日夫科维奇'],
  },
  克罗地亚: {
    first: ['卢卡', '安特', '伊戈尔', '马特奥', '多米尼克', '佩塔尔'],
    last: ['科瓦奇', '马林诺维奇', '巴比奇', '佩里奇', '诺瓦克', '尤里奇'],
  },
  尼日利亚: {
    first: ['易卜拉欣', '塞缪尔', '维克托', '丹尼尔', '奇迪', '埃马纽埃尔', '摩西', '奥卢'],
    last: ['迪亚洛', '奥科耶', '恩迪亚耶', '阿德巴约', '奥比', '埃泽', '乌多', '阿金'],
  },
  塞内加尔: {
    first: ['穆萨', '谢赫', '拉明', '帕普', '易卜拉欣', '阿马杜'],
    last: ['萨尔', '恩迪亚耶', '法耶', '迪奥普', '盖耶', '西塞'],
  },
  韩国: {
    first: ['金志勋', '朴成民', '李在赫', '郑佑镇', '崔珉宇', '姜到贤', '赵成焕', '韩承宇'],
    last: [''],
  },
  日本: {
    first: ['佐藤健太', '高桥悠真', '田中翔', '小林亮', '伊藤大辉', '中村拓海', '山本凌', '铃木阳斗'],
    last: [''],
  },
  澳大利亚: {
    first: ['杰克', '哈里', '卢克', '利亚姆', '诺亚', '奥利弗'],
    last: ['莫里森', '威尔逊', '安德森', '坎贝尔', '瑞安', '特纳'],
  },
  哥伦比亚: {
    first: ['胡安·卡米洛', '安德烈斯', '路易斯·费尔南多', '豪尔赫·伊万', '卡洛斯·安德烈斯'],
    last: ['洛佩斯', '穆尼奥斯', '戈麦斯', '鲁伊斯', '莫雷诺'],
  },
  加纳: {
    first: ['夸梅', '科菲', '约瑟夫', '阿卜杜勒'],
    last: ['阿萨莫阿', '奥乌苏', '门萨', '拉赫曼'],
  },
  葡萄牙: {
    first: ['若昂', '贡萨洛', '迪奥戈', '努诺', '佩德罗'],
    last: ['丰塞卡', '里贝罗', '平托', '科雷亚', '莫雷拉'],
  },
  西班牙: {
    first: ['哈维', '塞尔吉奥', '巴勃罗', '阿德里安', '伊万'],
    last: ['莫雷诺', '卡斯特罗', '纳瓦罗', '加西亚', '埃雷拉'],
  },
};

const POSITION_NATION_POOL: Record<string, string[]> = {
  ST: ['巴西', '尼日利亚', '阿根廷', '塞内加尔', '哥伦比亚'],
  AM: ['巴西', '阿根廷', '日本', '韩国', '葡萄牙', '西班牙', '哥伦比亚'],
  LW: ['巴西', '阿根廷', '日本', '韩国', '葡萄牙', '哥伦比亚'],
  RW: ['巴西', '阿根廷', '日本', '韩国', '西班牙', '塞内加尔'],
  CB: ['塞尔维亚', '克罗地亚', '塞内加尔', '尼日利亚'],
  DM: ['塞尔维亚', '克罗地亚', '日本', '韩国', '澳大利亚', '加纳'],
  CM: ['塞尔维亚', '克罗地亚', '日本', '韩国', '澳大利亚'],
  LB: ['巴西', '韩国', '澳大利亚'],
  RB: ['巴西', '韩国', '澳大利亚'],
  GK: ['塞尔维亚', '澳大利亚'],
};

interface SquadPlanEntry {
  id: string;
  position: Position;
  preferredNumber: number;
  offset: number;
  importable?: boolean;
}

/** 23-man squad template — balanced across every supported formation. */
const SQUAD_PLAN: SquadPlanEntry[] = [
  { id: 'gk1', position: 'GK', preferredNumber: 1, offset: 1 },
  { id: 'gk2', position: 'GK', preferredNumber: 12, offset: -8 },
  { id: 'cb1', position: 'CB', preferredNumber: 4, offset: 2, importable: true },
  { id: 'cb2', position: 'CB', preferredNumber: 5, offset: -1 },
  { id: 'cb3', position: 'CB', preferredNumber: 3, offset: -5 },
  { id: 'cb4', position: 'CB', preferredNumber: 15, offset: -9 },
  { id: 'lb1', position: 'LB', preferredNumber: 17, offset: 0 },
  { id: 'lb2', position: 'LB', preferredNumber: 23, offset: -8 },
  { id: 'rb1', position: 'RB', preferredNumber: 2, offset: 1 },
  { id: 'rb2', position: 'RB', preferredNumber: 16, offset: -7 },
  { id: 'dm1', position: 'DM', preferredNumber: 6, offset: 0, importable: true },
  { id: 'dm2', position: 'DM', preferredNumber: 18, offset: -6 },
  { id: 'cm1', position: 'CM', preferredNumber: 8, offset: 2 },
  { id: 'cm2', position: 'CM', preferredNumber: 14, offset: -5 },
  { id: 'cm3', position: 'CM', preferredNumber: 20, offset: -7 },
  { id: 'am1', position: 'AM', preferredNumber: 10, offset: 3, importable: true },
  { id: 'am2', position: 'AM', preferredNumber: 21, offset: -4 },
  { id: 'lw1', position: 'LW', preferredNumber: 11, offset: 3, importable: true },
  { id: 'lw2', position: 'LW', preferredNumber: 19, offset: -6 },
  { id: 'rw1', position: 'RW', preferredNumber: 7, offset: 0, importable: true },
  { id: 'rw2', position: 'RW', preferredNumber: 22, offset: -4 },
  { id: 'st1', position: 'ST', preferredNumber: 9, offset: 5, importable: true },
  { id: 'st2', position: 'ST', preferredNumber: 24, offset: -3 },
];

const POSITION_HEIGHT: Record<Position, [number, number]> = {
  GK: [187, 196],
  CB: [182, 192],
  LB: [170, 181],
  RB: [170, 181],
  DM: [176, 187],
  CM: [172, 184],
  AM: [169, 181],
  LW: [168, 180],
  RW: [168, 180],
  ST: [178, 190],
};

const PREFERRED_FOOT: Record<Position, ('L' | 'R')[]> = {
  GK: ['R', 'R', 'L'],
  CB: ['R', 'R', 'R', 'L'],
  LB: ['L', 'L', 'L', 'R'],
  RB: ['R', 'R', 'R', 'L'],
  DM: ['R', 'R', 'L'],
  CM: ['R', 'R', 'L', 'R'],
  AM: ['R', 'L', 'R', 'R'],
  LW: ['L', 'L', 'R', 'R'],
  RW: ['R', 'R', 'L', 'R'],
  ST: ['R', 'R', 'R', 'L'],
};

function generateChineseName(rng: Rng, used: Set<string>): string {
  for (let attempt = 0; attempt < 80; attempt++) {
    const surname = rng.pick(CN_SURNAMES);
    const given = rng.pick(CN_GIVEN);
    const name = surname + given;
    if (!used.has(name) && name.length >= 2) {
      used.add(name);
      return name;
    }
  }
  // Extremely unlikely fallback.
  let i = 1;
  while (used.has(`球员${i}`)) i++;
  used.add(`球员${i}`);
  return `球员${i}`;
}

function generateForeignName(rng: Rng, position: Position, used: Set<string>): { name: string; nationality: string } {
  const nations = POSITION_NATION_POOL[position] ?? ['巴西'];
  for (let attempt = 0; attempt < 120; attempt++) {
    const nationality = rng.pick(nations);
    const pool = FOREIGN_POOLS[nationality];
    if (!pool) continue;
    let name: string;
    if (pool.last[0] === '') {
      name = rng.pick(pool.first);
    } else {
      name = `${rng.pick(pool.first)}·${rng.pick(pool.last)}`;
    }
    if (!used.has(name)) {
      used.add(name);
      return { name, nationality };
    }
  }
  // Fallback with suffix to keep uniqueness.
  const nationality = nations[0];
  let base = generateChineseName(rng, used);
  return { name: base, nationality };
}

function generateAttrs(target: number, position: Position, rng: Rng): Attributes {
  const weights = POSITION_WEIGHTS[position];
  const attrs = {} as Attributes;
  for (const key of ATTR_KEYS) {
    const w = weights[key] ?? 0;
    const bonus = w > 0 ? (w - 1 / ATTR_KEYS.length) * 22 * 2.2 : 0;
    const noise = rng.gauss(0, 2.6);
    attrs[key] = Math.max(32, Math.min(98, Math.round(target + bonus + noise)));
  }
  if (position !== 'GK') attrs.goalkeeping = Math.max(22, Math.min(58, Math.round(target * 0.42 + rng.range(-4, 4))));
  if (position === 'GK') {
    // Keep outfield attributes plausible for a keeper.
    attrs.pace = Math.min(attrs.pace, 64);
    attrs.shooting = Math.min(attrs.shooting, 42);
    attrs.dribbling = Math.min(attrs.dribbling, 58);
  }
  // Calibrate overall to target by shifting every attribute.
  for (let pass = 0; pass < 3; pass++) {
    const current = calcOverall(position, attrs);
    const delta = target - current;
    if (Math.abs(delta) < 1) break;
    for (const key of ATTR_KEYS) {
      if (position !== 'GK' && key === 'goalkeeping') continue;
      attrs[key] = Math.max(28, Math.min(99, Math.round(attrs[key] + delta)));
    }
  }
  return attrs;
}

const VALUE_TABLE: [number, number][] = [
  [55, 12],
  [60, 25],
  [64, 45],
  [68, 80],
  [70, 110],
  [72, 150],
  [74, 200],
  [76, 280],
  [78, 380],
  [80, 520],
  [82, 720],
  [84, 1000],
  [86, 1400],
  [88, 1900],
  [90, 2600],
  [93, 3800],
];

function valueFor(ovr: number, age: number): number {
  let base = 12;
  for (const [o, v] of VALUE_TABLE) {
    if (ovr >= o) base = v;
  }
  let ageFactor = 1;
  if (age <= 20) ageFactor = 1.18;
  else if (age <= 23) ageFactor = 1.12;
  else if (age <= 27) ageFactor = 1.0;
  else if (age <= 30) ageFactor = 0.82;
  else if (age <= 32) ageFactor = 0.58;
  else if (age <= 34) ageFactor = 0.38;
  else ageFactor = 0.22;
  return Math.max(8, Math.round((base * ageFactor) / 5) * 5);
}

function wageFor(value: number, age: number): number {
  const base = Math.max(24, Math.round((value * 0.15) / 5) * 5);
  const ageFactor = age <= 21 ? 0.6 : age <= 24 ? 0.85 : age >= 33 ? 0.85 : 1;
  return Math.max(18, Math.round((base * ageFactor) / 5) * 5);
}

export interface GeneratedPlayer extends Player {}

/** Generate every club's 23-man squad plus free agents. */
export function generatePlayers(clubs: ClubDef[], userClubId: string, seed: number): Record<string, Player> {
  const rng = createRng(seed ^ 0x5f3759df);
  const used = new Set<string>();
  const players: Record<string, Player> = {};

  for (let ci = 0; ci < clubs.length; ci++) {
    const def = clubs[ci];
    const importSlots = new Set(['st1', 'am1', 'cb1', ci < 4 ? 'lw1' : 'dm1']);
    const usedNumbers = new Set<number>();

    for (const entry of SQUAD_PLAN) {
      const isImport = importSlots.has(entry.id);
      const isYoungProspect = entry.id === 'cm3' || entry.id === 'lw2' || entry.id === 'rw2';
      let age: number;
      if (entry.offset >= 3) age = rng.int(25, 30);
      else if (entry.offset >= 0) age = rng.int(23, 31);
      else if (isYoungProspect) age = rng.int(18, 21);
      else if (entry.id === 'gk2') age = rng.int(22, 34);
      else age = rng.int(21, 33);

      const targetOvr = Math.max(54, Math.min(94, Math.round(def.strength + entry.offset + rng.range(-1.2, 1.2))));
      const attrs = generateAttrs(targetOvr, entry.position, rng);
      const ovr = calcOverall(entry.position, attrs);

      let name: string;
      let nationality: string;
      if (isImport) {
        const f = generateForeignName(rng, entry.position, used);
        name = f.name;
        nationality = f.nationality;
      } else {
        name = generateChineseName(rng, used);
        nationality = '中国';
      }

      let number = entry.preferredNumber;
      while (usedNumbers.has(number)) number += 1;
      usedNumbers.add(number);

      const potential =
        age <= 20
          ? Math.min(96, ovr + rng.int(9, 16))
          : age <= 23
            ? Math.min(94, ovr + rng.int(4, 10))
            : age <= 27
              ? Math.min(92, ovr + rng.int(1, 5))
              : Math.min(ovr + 1, 92);
      const value = valueFor(ovr, age);
      const wage = wageFor(value, age);
      const height = rng.int(POSITION_HEIGHT[entry.position][0], POSITION_HEIGHT[entry.position][1]);
      const foot = rng.pick(PREFERRED_FOOT[entry.position]);

      const player: Player = {
        id: `p-${def.id}-${entry.id}`,
        clubId: def.id,
        name,
        number,
        position: entry.position,
        age,
        nationality,
        height,
        foot,
        attrs,
        ovr,
        potential,
        value,
        wage,
        contractYears: rng.int(1, 4),
        morale: rng.int(64, 82),
        form: rng.int(48, 72),
        fitness: rng.int(90, 100),
        seasonStats: { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, cleanSheets: 0, saves: 0 },
        injuryWeeks: 0,
        suspension: 0,
        transferListed: false,
        isStar: false,
        avatarSeed: rng.int(1, 99999),
      };
      players[player.id] = player;
    }

    // Mark stars: top 3 by overall in the squad.
    const squad = Object.values(players).filter((p) => p.clubId === def.id);
    squad
      .sort((a, b) => b.ovr - a.ovr || a.age - b.age)
      .slice(0, 3)
      .forEach((p) => {
        p.isStar = true;
        p.morale = Math.min(92, p.morale + 6);
      });

    // AI clubs place a few squad players on the market.
    if (def.id !== userClubId) {
      const listedIds = ['st2', 'am2', 'dm2'];
      if (ci % 2 === 0) listedIds.push('cb3');
      for (const pid of listedIds) {
        const p = players[`p-${def.id}-${pid}`];
        if (p) p.transferListed = true;
      }
      // A veteran or two may also be available.
      const older = squad.filter((p) => p.age >= 30 && !p.transferListed && p.ovr >= 68).sort((a, b) => b.age - a.age)[0];
      if (older) older.transferListed = true;
    }
  }

  // Free agents — a small pool of unattached players.
  const freePlan: { position: Position; ovr: number; age: number; import?: boolean }[] = [
    { position: 'GK', ovr: 74, age: 29 },
    { position: 'CB', ovr: 76, age: 30 },
    { position: 'LB', ovr: 73, age: 25 },
    { position: 'DM', ovr: 77, age: 28, import: true },
    { position: 'CM', ovr: 78, age: 26 },
    { position: 'AM', ovr: 79, age: 27, import: true },
    { position: 'LW', ovr: 77, age: 23 },
    { position: 'RW', ovr: 75, age: 29 },
    { position: 'ST', ovr: 80, age: 30, import: true },
    { position: 'ST', ovr: 72, age: 21 },
  ];
  freePlan.forEach((fp, i) => {
    let name: string;
    let nationality: string;
    if (fp.import) {
      const f = generateForeignName(rng, fp.position, used);
      name = f.name;
      nationality = f.nationality;
    } else {
      name = generateChineseName(rng, used);
      nationality = '中国';
    }
    const attrs = generateAttrs(fp.ovr, fp.position, rng);
    const ovr = calcOverall(fp.position, attrs);
    const value = Math.round((valueFor(ovr, fp.age) * 0.72) / 5) * 5;
    const wage = Math.max(24, Math.round((wageFor(value, fp.age) * 1.12) / 5) * 5);
    const player: Player = {
      id: `fa-${String(i + 1).padStart(2, '0')}`,
      clubId: FREE_AGENT_CLUB_ID,
      name,
      number: 30 + i,
      position: fp.position,
      age: fp.age,
      nationality,
      height: rng.int(POSITION_HEIGHT[fp.position][0], POSITION_HEIGHT[fp.position][1]),
      foot: rng.pick(PREFERRED_FOOT[fp.position]),
      attrs,
      ovr,
      potential: Math.min(93, ovr + (fp.age <= 24 ? 9 : 2)),
      value,
      wage,
      contractYears: 1,
      morale: rng.int(68, 86),
      form: rng.int(52, 74),
      fitness: rng.int(88, 99),
      seasonStats: { apps: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratingSum: 0, minutes: 0, cleanSheets: 0, saves: 0 },
      injuryWeeks: 0,
      suspension: 0,
      transferListed: true,
      isStar: false,
      avatarSeed: rng.int(1, 99999),
    };
    players[player.id] = player;
  });

  return players;
}

export function createClubFromDef(def: ClubDef): Club {
  return {
    id: def.id,
    name: def.name,
    shortName: def.shortName,
    englishName: def.englishName,
    code: def.code,
    city: def.city,
    stadium: def.stadium,
    capacity: def.capacity,
    emblemChar: def.emblemChar,
    colors: def.colors,
    pattern: def.pattern,
    reputation: def.reputation,
    targetRank: def.targetRank,
    expectationLabel: def.expectationLabel,
    budget: def.budget,
    wageBudget: def.wageBudget,
    boardConfidence: 72,
    fanMood: 68,
    formation: def.formation,
    tactics: def.tactics,
    difficulty: def.difficulty,
    tagline: def.tagline,
  };
}

export function createClubs(): Record<string, Club> {
  const out: Record<string, Club> = {};
  for (const def of CLUB_DEFS) out[def.id] = createClubFromDef(def);
  return out;
}

export function getClubDef(clubId: string): ClubDef | undefined {
  return CLUB_DEFS.find((c) => c.id === clubId);
}

// Keep the linter honest about imported constants used by re-exports.
export const MENTALITY_ORDER = MENTALITY_OPTIONS.map((m) => m.value);
