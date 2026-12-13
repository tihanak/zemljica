import type { ReactNode } from 'react';
import { brand } from '../brand';

export function Logo() {
  return (
    <span className="logo">
      <svg width="24" height="22" viewBox="0 0 24 22" aria-hidden="true">
        <polygon points="4,6 17,3 20,15 6,18" fill={brand.colors.ember} />
        <path d="M2,9 C2,1 21,-1 22,8 C23,16 15,21 8,20 C2,19 0,13 3,8" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {brand.name}<small>{brand.byline}</small>
    </span>
  );
}

export function TopBar({ sub, right }: { sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="topbar">
      <div style={{ minWidth: 0 }}>
        <Logo />
        {sub && <div className="sub">{sub}</div>}
      </div>
      {right}
    </header>
  );
}
