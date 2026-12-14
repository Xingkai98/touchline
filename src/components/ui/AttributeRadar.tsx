import type { Attributes } from '../../game/types';
import { ATTR_LABELS, RADAR_ATTRS } from '../../game/constants';

export interface AttributeRadarProps {
  attrs: Attributes;
  size?: number;
  color?: string;
  showValues?: boolean;
  compareAttrs?: Attributes;
  compareColor?: string;
}

/** Eight-axis radar chart for player attributes. */
export function AttributeRadar({
  attrs,
  size = 248,
  color = '#d2ff5c',
  showValues = true,
  compareAttrs,
  compareColor = '#82d4ff',
}: AttributeRadarProps) {
  const cx = size / 2;
  const cy = size / 2 + 2;
  const radius = size * 0.335;
  const n = RADAR_ATTRS.length;
  const rings = [0.25, 0.5, 0.75, 1];

  const pointFor = (index: number, value: number, scale = radius) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / n;
    const r = (Math.max(20, Math.min(100, value)) / 100) * scale;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  };

  const polygon = (values: number[]) =>
    values.map((v, i) => {
      const p = pointFor(i, v);
      return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }).join(' ') + ' Z';

  const gridPolygon = (scale: number) =>
    RADAR_ATTRS.map((_, i) => pointFor(i, 100, radius * scale))
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ') + ' Z';

  const data = RADAR_ATTRS.map((k) => attrs[k] ?? 50);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="radar" role="img" aria-label="球员能力雷达图">
      <defs>
        <radialGradient id="radar-fill" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="100%" stopColor={color} stopOpacity="0.08" />
        </radialGradient>
      </defs>
      {rings.map((s) => (
        <path key={s} d={gridPolygon(s)} fill={s === 1 ? 'rgba(255,255,255,0.018)' : 'none'} stroke="rgba(235,241,225,0.13)" strokeWidth="1" />
      ))}
      {RADAR_ATTRS.map((_, i) => {
        const p = pointFor(i, 100);
        return <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="rgba(235,241,225,0.1)" strokeWidth="1" />;
      })}

      {compareAttrs && (
        <path d={polygon(RADAR_ATTRS.map((k) => compareAttrs[k] ?? 50))} fill="none" stroke={compareColor} strokeWidth="1.5" strokeDasharray="4 3" opacity="0.8" />
      )}

      <path d={polygon(data)} fill="url(#radar-fill)" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      {RADAR_ATTRS.map((k, i) => {
        const p = pointFor(i, data[i]);
        return <circle key={k} cx={p.x} cy={p.y} r="3" fill="#07100c" stroke={color} strokeWidth="1.8" />;
      })}

      {RADAR_ATTRS.map((k, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const lr = radius + (size > 230 ? 24 : 20);
        const lx = cx + Math.cos(angle) * lr;
        const ly = cy + Math.sin(angle) * lr;
        const anchor = Math.abs(Math.cos(angle)) < 0.25 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end';
        const dy = Math.sin(angle) > 0.5 ? 8 : Math.sin(angle) < -0.5 ? -4 : 3;
        return (
          <g key={k}>
            <text x={lx} y={ly + dy} textAnchor={anchor} fill="#94a49a" fontSize="10.5" fontWeight={600} fontFamily="'Manrope', 'Microsoft YaHei', sans-serif">
              {ATTR_LABELS[k]}
            </text>
            {showValues && (
              <text x={lx} y={ly + dy + 12} textAnchor={anchor} fill={color} fontSize="11.5" fontWeight={700} fontFamily="'Barlow Condensed', sans-serif">
                {Math.round(data[i])}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
