import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtArea, fmtEur, useT } from '../i18n';
import { api } from '../lib/api';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';

interface Fav { id: number; broj: string; area_m2: number; ko_name: string; price_eur: number | null }

function Saved() {
  const t = useT();
  const [items, setItems] = useState<Fav[] | null>(null);
  useEffect(() => { api<Fav[]>('/api/favorites').then(setItems).catch(() => setItems([])); }, []);
  return (
    <div className="page-inner">
      <h1 className="page-title">{t('saved.title')}</h1>
      {items === null && <p>{t('common.loading')}</p>}
      {items?.length === 0 && <p className="muted">{t('saved.empty')}</p>}
      <div className="list">
        {items?.map((f) => (
          <Link key={f.id} to={`/?cestica=${f.id}`} className="conv-item">
            <div className="row between">
              <span className="mono" style={{ fontWeight: 600 }}>k.č. {f.broj}</span>
              {f.price_eur ? <span className="tag lime">{fmtEur(f.price_eur)}</span> : <span className="tag">{t('parcel.notForSale')}</span>}
            </div>
            <span className="muted" style={{ fontSize: 13 }}>K.O. {f.ko_name} · <span className="mono">{fmtArea(f.area_m2)}</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function SavedScreen() {
  return <div className="page" style={{ padding: 0 }}><TopBar /><RequireLogin><Saved /></RequireLogin></div>;
}
