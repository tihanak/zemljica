import { useMemo, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { LangContext, useT, type Lang } from './i18n';
import { currentLang, rememberLang } from './i18n/locale';
import { applyLang } from './brand';
import { DEMO } from './lib/api';
import { SessionProvider, useSession } from './lib/session';
import { Intro, introNeeded } from './components/Intro';
import { Icon } from './components/Icon';
import { Toaster } from './lib/toast';
import { MapScreen } from './screens/MapScreen';
import { SavedScreen } from './screens/SavedScreen';
import { SellScreen, NewListingScreen, ListingScreen } from './screens/SellScreens';
import { MessagesScreen, ConversationScreen } from './screens/MessagesScreens';
import { ProfileScreen } from './screens/ProfileScreen';
import { AdminScreen } from './screens/AdminScreen';
import { MarketScreen } from './screens/MarketScreen';
import { PrivateMapScreen } from './screens/PrivateMapScreen';
import { BuildScreen, GuideScreen, TaxScreen, ToolsScreen } from './screens/ToolsScreens';
import { LeadReplyScreen } from './screens/LeadReplyScreen';

function BottomNav() {
  const t = useT();
  const { me } = useSession();
  const loc = useLocation();
  // biranje vlastite čestice događa se na karti, ali pripada kartici "Prodajem"
  const selling = loc.pathname === '/' && new URLSearchParams(loc.search).has('prodajem');
  return (
    <nav className="bottomnav" aria-label={t('nav.menu')}>
      <NavLink to="/" end className={({ isActive }) => (isActive && !selling ? 'active' : '')}><Icon name="map" />{t('nav.map')}</NavLink>
      <NavLink to="/spremljeno">
        <Icon name="bookmark" />{t('nav.saved')}
        {!!me?.notifications && <span className="badge" aria-label={t('saved.unread', { n: me.notifications })}>{me.notifications}</span>}
      </NavLink>
      <NavLink to="/prodajem" className={({ isActive }) => (isActive || selling ? 'active' : '')}><Icon name="plus" />{t('nav.sell')}</NavLink>
      <NavLink to="/poruke">
        <Icon name="chat" />{t('nav.messages')}
        {!!me?.unread && <span className="badge" aria-label={t('messages.unread', { n: me.unread })}>{me.unread}</span>}
      </NavLink>
    </nav>
  );
}

function Shell() {
  const loc = useLocation();
  const t = useT();
  const [intro, setIntro] = useState(() => introNeeded(loc.pathname, loc.search));
  // razgovor i odgovor prodavatelja bez računa nemaju donji izbornik
  const inThread = /^\/(poruke\/.+|odgovor\/)/.test(loc.pathname);
  return (
    <div className={intro ? 'app with-intro' : 'app'}>
      {DEMO && <div className="demo-banner">{t('demo.banner')}</div>}
      <main className="app-main" inert={intro}>
        {/* karta ostaje montirana da se ne učitava ponovno pri promjeni kartice */}
        <div style={{ display: loc.pathname === '/' ? 'block' : 'none', position: 'absolute', inset: 0 }}>
          <MapScreen active={loc.pathname === '/'} />
        </div>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/spremljeno" element={<SavedScreen />} />
          <Route path="/prodajem" element={<SellScreen />} />
          <Route path="/prodajem/novi" element={<NewListingScreen />} />
          <Route path="/prodajem/:id" element={<ListingScreen />} />
          <Route path="/poruke" element={<MessagesScreen />} />
          <Route path="/poruke/:id" element={<ConversationScreen />} />
          <Route path="/profil" element={<ProfileScreen />} />
          <Route path="/admin" element={<AdminScreen />} />
          <Route path="/trziste" element={<MarketScreen />} />
          <Route path="/moja-karta" element={<PrivateMapScreen />} />
          <Route path="/alati" element={<ToolsScreen />} />
          <Route path="/alati/porez" element={<TaxScreen />} />
          <Route path="/alati/gradnja" element={<BuildScreen />} />
          <Route path="/vodici/:slug" element={<GuideScreen />} />
          <Route path="/odgovor/:token" element={<LeadReplyScreen />} />
        </Routes>
      </main>
      {!inThread && !intro && <BottomNav />}
      {intro && <Intro onDone={() => setIntro(false)} />}
      <Toaster />
    </div>
  );
}

export function App() {
  const [lang, setLangState] = useState<Lang>(currentLang);
  const value = useMemo(() => ({ lang, setLang: (l: Lang) => { rememberLang(l); applyLang(l); setLangState(l); } }), [lang]);
  return (
    <LangContext.Provider value={value}>
      <SessionProvider>
        <Shell />
      </SessionProvider>
    </LangContext.Provider>
  );
}
