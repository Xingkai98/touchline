export interface FormDotsProps {
  form: ('W' | 'D' | 'L')[];
  size?: 'sm' | 'md';
  emptyLabel?: string;
}

const LABEL: Record<'W' | 'D' | 'L', string> = { W: '胜', D: '平', L: '负' };

export function FormDots({ form, size = 'sm', emptyLabel = '—' }: FormDotsProps) {
  if (!form.length) return <span className="faint">{emptyLabel}</span>;
  return (
    <span className={`form-dots form-dots--${size}`} title={form.map((f) => LABEL[f]).join(' ')}>
      {form.map((f, i) => (
        <span key={i} className={`form-dot form-dot--${f}`} aria-label={LABEL[f]}>
          {LABEL[f]}
        </span>
      ))}
    </span>
  );
}
