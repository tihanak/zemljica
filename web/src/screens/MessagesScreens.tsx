import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { priceOf } from '../lib/deal';
import { useT, locale } from '../i18n';
import { landStyle } from '../lib/land';
import { api, type Conversation, type ConversationSummary } from '../lib/api';
import { useSession } from '../lib/session';
import { RequireLogin } from '../components/RequireLogin';
import { TopBar } from '../components/TopBar';
import { Icon } from '../components/Icon';
import { ConversationMenu, Offers } from '../components/Offers';

const when = (d: string) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d));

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
              <b>{c.other_name}{c.unread > 0 && <em aria-label={t('messages.unread', { n: c.unread })}>{c.unread}</em>}</b>
              <span className="ellipsis">{c.last_body}</span>
              <small>{c.private && <><Icon name="shield" size={14} /> {t('chat.private')}, </>}{c.listing_title}{c.price_eur != null && `, ${priceOf(c.price_eur, c, t)}`}{c.ended_at && `, ${t('chat.endedShort')}`}</small>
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
  const [menu, setMenu] = useState(false);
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
            <span>{conv.private && `${t('chat.private')}, `}{conv.i_am_owner ? t('messages.buyer') : t('messages.owner')}, {conv.listing_title}{conv.price_eur != null && `, ${priceOf(conv.price_eur, conv, t)}`}</span>
          </div>
        )}
        {conv && <button className="sq" aria-label={t('chat.menu')} onClick={() => setMenu(true)} style={{ marginLeft: 'auto' }}><Icon name="more" /></button>}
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
      {conv && <Offers conv={conv} onChanged={load} />}
      {conv?.ended_at && <p className="chat-note" role="status">{t('chat.endedText')}</p>}
      {conv?.blocked && <p className="chat-note" role="status">{t('chat.blockedText')}</p>}
      {menu && conv && <ConversationMenu conv={conv} onClose={() => setMenu(false)} onChanged={load} />}
      <form className="composer" onSubmit={send} hidden={!!conv?.ended_at || !!conv?.blocked}>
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
