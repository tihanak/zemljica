import type { ReactNode } from 'react';
import { brand } from '../brand';

export function TopBar({ sub, right }: { sub?: ReactNode; right?: ReactNode }) {
  return (
    <header className="topbar">
      <div style={{ minWidth: 0 }}>
        <div className="brand">{brand.name.toUpperCase()}<span>.</span></div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {right}
    </header>
  );
}
