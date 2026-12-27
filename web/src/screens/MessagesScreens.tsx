import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fmtEur, useT } from '../i18n';
import { landStyle } from '../lib/land';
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
    <>
      <div className="page-inner">
        <h1 className="page-title">{t('messages.title')}</h1>
        {items?.length === 0 && <p>{t('messages.empty')}</p>}
      </div>
      <div className="bands">
        {items?.map((c) => (
          <Link key={c.id} to={`/poruke/${c.id}`} className="band" style={landStyle(c.land_type)}>
            <span className="grow">
              <b>{c.other_name}{c.unread > 0 && <em aria-label={`${c.unread} nepročitano`}>{c.unread}</em>}</b>
              <span className="ellipsis">{c.last_body}</span>
              <small>{c.listing_title}, {fmtEur(c.price_eur)}</small>
              {c.reply_due && <small><Icon name="clock" size={15} /> {Date.parse(c.reply_due) < Date.now() ? t('messages.replyLate') : t('messages.replyDue', { time: when(c.reply_due) })}</small>}
            </span>
            <small>{when(c.last_at)}</small>
          </Link>
        ))}
      </div>
    </>
  );
}

export function MessagesScreen() {
  return <div className="page"><TopBar /><RequireLogin><List /></RequireLogin></div>;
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
    <div className="overlay chat" style={landStyle(conv?.land_type)}>
      <div className="overlay-head">
        <button onClick={() => nav('/poruke')} aria-label={t('common.back')} className="sq"><Icon name="back" /></button>
        {conv && (
          <div className="t">
            <h1>{conv.other_name}</h1>
            <span>{conv.i_am_owner ? t('messages.buyer') : t('messages.owner')}, {conv.listing_title}, {fmtEur(conv.price_eur)}</span>
          </div>
        )}
      </div>
      <div className="thread">
        {error && <div className="error">{error}</div>}
        {conv?.messages.map((m) => (
          <div key={m.id} className={'bubble' + (m.mine ? ' mine' : '')}>
            {m.body}
            <span className="when">{when(m.created_at)}</span>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <label htmlFor="reply" className="sr-only">{t('messages.placeholder')}</label>
        <textarea id="reply" rows={1} placeholder={t('messages.placeholder')} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
        <button className="btn">{t('messages.send')}</button>
      </form>
    </div>
  );
}

export function ConversationScreen() {
  return <RequireLogin><Thread /></RequireLogin>;
}
