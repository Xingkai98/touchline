import type { MatchEvent, Player } from './types';

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 万欧 → "€4,500万" */
export function formatMoney(wan: number): string {
  const rounded = Math.round(wan);
  return `€${rounded.toLocaleString('en-US')}万`;
}

/** 万欧 → "€4,500万" for transfer budgets; free → "自由身" */
export function formatFee(wan: number): string {
  if (wan <= 0) return '自由身';
  return formatMoney(wan);
}

/** Annual wage, e.g. "€180万/年". */
export function formatWage(wan: number): string {
  return `${formatMoney(wan)}/年`;
}

export function formatRating(v: number): string {
  return v.toFixed(1);
}

/** "2027-02-20" → "2027年2月20日" */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${y}年${m}月${d}日`;
}

/** "2027-02-20" → "2月20日" */
export function formatDateShort(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  if (!m || !d) return iso;
  return `${m}月${d}日`;
}

/** "2027-02-20" → "周六" */
export function formatWeekday(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][day] ?? '';
}

/** "2027-02-20" → "02.20" */
export function formatDateDot(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  if (!m || !d) return iso;
  return `${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function formatEventMinute(ev: Pick<MatchEvent, 'minute' | 'stoppage'>): string {
  return ev.stoppage ? `${ev.minute}+${ev.stoppage}'` : `${ev.minute}'`;
}

/** Compact touchline name: Chinese names → last two characters; imports → last name. */
export function shortName(name: string): string {
  if (!name) return '';
  if (name.includes('·')) {
    const parts = name.split('·');
    return parts[parts.length - 1];
  }
  if (/^[\u4e00-\u9fa5]+$/.test(name)) {
    return name.length <= 2 ? name : name.slice(-2);
  }
  return name.length > 9 ? name.slice(0, 9) : name;
}

export function playerDisplayName(p: Pick<Player, 'name'>): string {
  return p.name;
}

export function formLabel(form: number): { label: string; tone: 'hot' | 'good' | 'ok' | 'cold' } {
  if (form >= 78) return { label: '火热', tone: 'hot' };
  if (form >= 60) return { label: '良好', tone: 'good' };
  if (form >= 42) return { label: '一般', tone: 'ok' };
  return { label: '低迷', tone: 'cold' };
}

export function moraleLabel(morale: number): { label: string; tone: 'great' | 'good' | 'ok' | 'low' } {
  if (morale >= 80) return { label: '高昂', tone: 'great' };
  if (morale >= 62) return { label: '积极', tone: 'good' };
  if (morale >= 42) return { label: '平稳', tone: 'ok' };
  return { label: '低落', tone: 'low' };
}

export function fitnessLabel(fitness: number): { label: string; tone: 'great' | 'good' | 'ok' | 'low' } {
  if (fitness >= 85) return { label: '充沛', tone: 'great' };
  if (fitness >= 68) return { label: '良好', tone: 'good' };
  if (fitness >= 50) return { label: '疲劳', tone: 'ok' };
  return { label: '透支', tone: 'low' };
}

export function ratingTone(rating: number): 'elite' | 'great' | 'good' | 'avg' | 'poor' {
  if (rating >= 8.2) return 'elite';
  if (rating >= 7.3) return 'great';
  if (rating >= 6.5) return 'good';
  if (rating >= 5.8) return 'avg';
  return 'poor';
}

export function plural(n: number, unit: string): string {
  return `${n}${unit}`;
}

export function ordinal(n: number): string {
  return `第 ${n} 名`;
}
