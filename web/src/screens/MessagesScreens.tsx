import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fmtEur, useT } from '../i18n';
import { api, type Conversation, type ConversationSummary } from '../lib/api';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';

const when = (d: string) => new Intl.DateTimeFormat('hr-HR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d));

function List() {
  const t = useT();
  const [items, setItems] = useState<ConversationSummary[] | null>(null);
  useEffect(() => { api<ConversationSummary[]>('/api/conversations').then(setItems).catch(() => setItems([])); }, []);
  return (
    <div className="page-inner">
      <h1 className="page-title">{t('messages.title')}</h1>
      {items?.length === 0 && <p className="muted">{t('messages.empty')}</p>}
      <div className="list">
        {items?.map((c) => (
          <Link key={c.id} to={`/poruke/${c.id}`} className={'conv-item' + (c.unread ? ' unread' : '')}>
            <div className="row between">
              <strong className="ellipsis">{c.other_name} <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>· {c.i_am_owner ? t('messages.buyer') : t('messages.owner')}</span></strong>
              <span className="mono muted" style={{ fontSize: 11 }}>{when(c.last_at)}</span>
            </div>
            <span className="mono" style={{ fontSize: 12 }}>k.č. {c.parcel_broj} · {c.listing_title} · {fmtEur(c.price_eur)}</span>
            <span className="ellipsis" style={{ fontSize: 14, fontWeight: c.unread ? 700 : 400 }}>{c.last_body}</span>
            {c.reply_due && (
              <span className="due" style={{ alignSelf: 'flex-start' }}>
                <Icon name="clock" size={13} />{Date.parse(c.reply_due) < Date.now() ? t('messages.replyLate') : t('messages.replyDue', { time: when(c.reply_due) })}
              </span>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function MessagesScreen() {
  return <div className="page" style={{ padding: 0 }}><TopBar /><RequireLogin><List /></RequireLogin></div>;
}

function Thread() {
  const t = useT();
  const { id } = useParams();
  const nav = useNavigate();
  const { refresh } = useSession();
  const [conv, setConv] = useState<Conversation | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try { setConv(await api<Conversation>(`/api/conversations/${id}`)); refresh(); } catch (e: any) { setError(e.message); }
  }, [id, refresh]);
  useEffect(() => { load(); const iv = setInterval(load, 8000); return () => clearInterval(iv); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [conv?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      const m = await api(`/api/conversations/${id}/messages`, { body: { body: text } });
      setConv((c) => (c ? { ...c, messages: [...c.messages, m] } : c));
      setText('');
    } catch (err: any) { setError(err.message); }
  };

  return (
    <div className="overlay" style={{ position: 'absolute' }}>
      <div className="overlay-head">
        <button onClick={() => nav('/poruke')} aria-label={t('common.back')} className="round-btn soft"><Icon name="back" width={2.5} /></button>
        {conv && (
          <div className="t">
            <span className="k">{conv.listing_title} · {fmtEur(conv.price_eur)}</span>
            <h2>{conv.other_name}</h2>
            <span className="s">{conv.i_am_owner ? t('messages.buyer') : t('messages.owner')}</span>
          </div>
        )}
      </div>
      <div className="thread">
        {error && <div className="error">{error}</div>}
        {conv?.messages.map((m) => (
          <div key={m.id} className={'bubble' + (m.mine ? ' mine' : '')}>
            {m.body}
            <span className="when">{m.mine ? t('messages.you') + ' · ' : ''}{when(m.created_at)}</span>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <label htmlFor="reply" className="sr-only">{t('messages.placeholder')}</label>
        <textarea id="reply" rows={1} placeholder={t('messages.placeholder')} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
        <button className="btn btn-ember">{t('messages.send')}</button>
      </form>
    </div>
  );
}

export function ConversationScreen() {
  return <RequireLogin><Thread /></RequireLogin>;
}
