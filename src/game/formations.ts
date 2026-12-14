import type { Formation, FormationId, FormationSlot } from './types';

const slot = (
  id: string,
  label: string,
  position: FormationSlot['position'],
  x: number,
  y: number,
  line: FormationSlot['line'],
): FormationSlot => ({ id, label, position, x, y, line });

export const FORMATIONS: Record<FormationId, Formation> = {
  '4-3-3': {
    id: '4-3-3',
    name: '4-3-3',
    description: '经典三中场 + 双边锋，攻守转换流畅，适合主动掌控比赛。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('lb', '左后卫', 'LB', 0.24, -0.72, 'DEF'),
      slot('cb1', '中后卫', 'CB', 0.19, -0.23, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.19, 0.23, 'DEF'),
      slot('rb', '右后卫', 'RB', 0.24, 0.72, 'DEF'),
      slot('dm', '后腰', 'DM', 0.37, 0, 'MID'),
      slot('cm1', '中场', 'CM', 0.49, -0.22, 'MID'),
      slot('cm2', '中场', 'CM', 0.49, 0.22, 'MID'),
      slot('lw', '左边锋', 'LW', 0.66, -0.74, 'FWD'),
      slot('st', '中锋', 'ST', 0.77, 0, 'FWD'),
      slot('rw', '右边锋', 'RW', 0.66, 0.74, 'FWD'),
    ],
  },
  '4-2-3-1': {
    id: '4-2-3-1',
    name: '4-2-3-1',
    description: '双后腰保护防线，前腰串联三叉戟，结构稳固且富有层次。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('lb', '左后卫', 'LB', 0.24, -0.72, 'DEF'),
      slot('cb1', '中后卫', 'CB', 0.19, -0.23, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.19, 0.23, 'DEF'),
      slot('rb', '右后卫', 'RB', 0.24, 0.72, 'DEF'),
      slot('dm1', '后腰', 'DM', 0.36, -0.18, 'MID'),
      slot('dm2', '后腰', 'DM', 0.36, 0.18, 'MID'),
      slot('lw', '左边锋', 'LW', 0.61, -0.72, 'MID'),
      slot('am', '前腰', 'AM', 0.61, 0.0, 'MID'),
      slot('rw', '右边锋', 'RW', 0.61, 0.72, 'MID'),
      slot('st', '中锋', 'ST', 0.79, 0, 'FWD'),
    ],
  },
  '4-4-2': {
    id: '4-4-2',
    name: '4-4-2',
    description: '两条四人间平行站位，攻守直接，双前锋随时准备冲击。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('lb', '左后卫', 'LB', 0.24, -0.72, 'DEF'),
      slot('cb1', '中后卫', 'CB', 0.19, -0.23, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.19, 0.23, 'DEF'),
      slot('rb', '右后卫', 'RB', 0.24, 0.72, 'DEF'),
      slot('lm', '左前卫', 'LW', 0.49, -0.76, 'MID'),
      slot('cm1', '中场', 'CM', 0.46, -0.2, 'MID'),
      slot('cm2', '中场', 'CM', 0.46, 0.2, 'MID'),
      slot('rm', '右前卫', 'RW', 0.49, 0.76, 'MID'),
      slot('st1', '前锋', 'ST', 0.74, -0.14, 'FWD'),
      slot('st2', '前锋', 'ST', 0.74, 0.14, 'FWD'),
    ],
  },
  '3-5-2': {
    id: '3-5-2',
    name: '3-5-2',
    description: '三中卫 + 翼卫覆盖边路，中场人数优势明显，双前锋压迫防线。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('cb1', '中后卫', 'CB', 0.17, -0.34, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.15, 0.0, 'DEF'),
      slot('cb3', '中后卫', 'CB', 0.17, 0.34, 'DEF'),
      slot('lwb', '左翼卫', 'LB', 0.44, -0.82, 'MID'),
      slot('cm1', '中场', 'CM', 0.46, -0.2, 'MID'),
      slot('dm', '后腰', 'DM', 0.35, 0, 'MID'),
      slot('cm2', '中场', 'CM', 0.46, 0.2, 'MID'),
      slot('rwb', '右翼卫', 'RB', 0.44, 0.82, 'MID'),
      slot('st1', '前锋', 'ST', 0.74, -0.14, 'FWD'),
      slot('st2', '前锋', 'ST', 0.74, 0.14, 'FWD'),
    ],
  },
  '5-3-2': {
    id: '5-3-2',
    name: '5-3-2',
    description: '五后卫深度落位，三中场保护禁区，适合领先时锁死比赛。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('lwb', '左翼卫', 'LB', 0.25, -0.82, 'DEF'),
      slot('cb1', '中后卫', 'CB', 0.17, -0.32, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.14, 0.0, 'DEF'),
      slot('cb3', '中后卫', 'CB', 0.17, 0.32, 'DEF'),
      slot('rwb', '右翼卫', 'RB', 0.25, 0.82, 'DEF'),
      slot('cm1', '中场', 'CM', 0.47, -0.24, 'MID'),
      slot('dm', '后腰', 'DM', 0.38, 0, 'MID'),
      slot('cm2', '中场', 'CM', 0.47, 0.24, 'MID'),
      slot('st1', '前锋', 'ST', 0.74, -0.14, 'FWD'),
      slot('st2', '前锋', 'ST', 0.74, 0.14, 'FWD'),
    ],
  },
  '4-1-4-1': {
    id: '4-1-4-1',
    name: '4-1-4-1',
    description: '单后腰扫荡，四中场形成紧凑屏障，单箭头需要极强支点能力。',
    slots: [
      slot('gk', '门将', 'GK', 0.045, 0, 'GK'),
      slot('lb', '左后卫', 'LB', 0.24, -0.72, 'DEF'),
      slot('cb1', '中后卫', 'CB', 0.19, -0.23, 'DEF'),
      slot('cb2', '中后卫', 'CB', 0.19, 0.23, 'DEF'),
      slot('rb', '右后卫', 'RB', 0.24, 0.72, 'DEF'),
      slot('dm', '后腰', 'DM', 0.35, 0, 'MID'),
      slot('lm', '左前卫', 'LW', 0.53, -0.76, 'MID'),
      slot('cm1', '中场', 'CM', 0.5, -0.22, 'MID'),
      slot('cm2', '中场', 'CM', 0.5, 0.22, 'MID'),
      slot('rm', '右前卫', 'RW', 0.53, 0.76, 'MID'),
      slot('st', '中锋', 'ST', 0.76, 0, 'FWD'),
    ],
  },
};

export const FORMATION_LIST: Formation[] = Object.values(FORMATIONS);

export function getFormation(id: FormationId): Formation {
  return FORMATIONS[id] ?? FORMATIONS['4-3-3'];
}

/** Convert a formation slot to world coordinates for a team attacking in `dir`. */
export function slotToWorld(
  slotDef: Pick<FormationSlot, 'x' | 'y' | 'line'>,
  attackDir: 1 | -1,
  progress = 0,
): { x: number; y: number } {
  // progress shifts the whole shape up/down the pitch (positive = higher).
  const xNorm = slotDef.x + progress * (slotDef.line === 'GK' ? 0.02 : 0.1);
  const x = attackDir === 1 ? -52.5 + xNorm * 105 : 52.5 - xNorm * 105;
  const y = slotDef.y * 31 * (attackDir === 1 ? 1 : -1);
  return { x, y };
}
