import type { ReactNode } from 'react';

export interface PageHeaderProps {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ eyebrow, title, subtitle, actions, children }: PageHeaderProps) {
  return (
    <header className="ui-page-head">
      <div className="ui-page-head__main">
        {eyebrow && <div className="eyebrow ui-page-head__eyebrow">{eyebrow}</div>}
        <h1 className="ui-page-head__title display-cn">{title}</h1>
        {subtitle && <p className="ui-page-head__sub">{subtitle}</p>}
      </div>
      {actions && <div className="ui-page-head__actions">{actions}</div>}
      {children && <div className="ui-page-head__extra">{children}</div>}
    </header>
  );
}
