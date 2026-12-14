export interface BrandProps {
  size?: 'sm' | 'md' | 'lg';
  showSub?: boolean;
  className?: string;
}

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: '0 0 auto' }}>
      <rect width="40" height="40" rx="11" fill="#d2ff5c" />
      <path d="M9 29V11h6.2L26 22.2V11h5.5v18h-6.1L14.5 17.8V29Z" fill="#07100c" />
      <circle cx="31.2" cy="10.4" r="3.1" fill="#07100c" />
      <path d="M7 33.5H33" stroke="#07100c" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
    </svg>
  );
}

export function Brand({ size = 'md', showSub = true, className }: BrandProps) {
  const mark = size === 'lg' ? 46 : size === 'sm' ? 28 : 34;
  return (
    <div className={`brand brand--${size} ${className ?? ''}`}>
      <BrandMark size={mark} />
      <div className="brand__text">
        <div className="brand__name display">TOUCHLINE</div>
        {showSub && <div className="brand__sub">边线 · 真实足球经理</div>}
      </div>
    </div>
  );
}
