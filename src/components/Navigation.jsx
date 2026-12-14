import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  BookOpen,
  Building2,
  ChevronDown,
  CircleHelp,
  CreditCard,
  Ellipsis,
  FileCheck2,
  Fingerprint,
  GitBranch,
  Home,
  Inbox,
  LogOut,
  Menu,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { ThemeControl } from './ThemeControl.jsx';
import { Button } from './ui.jsx';
import './navigation.css';

const tools = [
  ['proofs', FileCheck2, 'Mes preuves'],
  ['circuits', GitBranch, 'Mes circuits'],
  ['issuers', BadgeCheck, 'Sources de confiance'],
];
const help = [
  ['guide', BookOpen, 'Comprendre le zero knowledge'],
  ['faq', CircleHelp, 'FAQ'],
];
const groups = {
  circuits: ['editor', 'generate', 'vat'],
  issuers: ['attestation', 'vat-authority', 'demo-tva'],
  received: ['invitation', 'vat-response', 'royalty-authority'],
  billing: ['payment'],
};

export function Navigation({ page, user, navigate, logout, mobile, setMobile, auth }) {
  const [opened, setOpened] = useState(null);
  const more = useRef(null);
  const account = useRef(null);
  const active = (key) => key === page || groups[key]?.includes(page);
  const go = (key) => {
    setOpened(null);
    navigate(key);
  };
  useEffect(() => {
    setOpened(null);
  }, [page, mobile, auth, user?.id]);
  useEffect(() => {
    if (!opened) return;
    const current = opened === 'account' ? account.current : more.current;
    const dismiss = (event) => {
      if (!current.contains(event.target)) setOpened(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [opened]);
  useEffect(() => {
    if (!mobile) return;
    const desktop = window.matchMedia('(min-width: 1001px)');
    const onResize = () => {
      if (desktop.matches) setMobile(false);
    };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [mobile, setMobile]);

  const primary = [
    ['home', Home, 'Vue d’ensemble'],
    ...(user
      ? [
          ['organizations', Building2, 'Espaces organisation'],
          ['received', Inbox, 'Demandes reçues'],
        ]
      : []),
    ['verify', ShieldCheck, 'Vérifier une preuve'],
  ];
  const secondary = [...tools, ...(user?.admin ? [['admin', Users, 'Administration']] : [])];
  const item = ([key, Icon, text]) => (
    <button
      type="button"
      className={'nav-link' + (active(key) ? ' is-active' : '')}
      key={key}
      aria-current={page === key ? 'page' : undefined}
      onClick={() => go(key)}
    >
      <Icon aria-hidden="true" size={18} />
      {text}
    </button>
  );
  const profile = (
    <>
      <a
        className="nav-link"
        href="/espace-personnel"
        aria-current={page === 'account' ? 'page' : undefined}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          go('account');
        }}
      >
        <UserRound size={18} aria-hidden="true" />
        Espace personnel
      </a>
      {item(['billing', CreditCard, 'Mon abonnement'])}
    </>
  );
  const disclosure = (id) => ({
    type: 'button',
    'aria-controls': 'nav-' + id,
    'aria-expanded': opened === id,
    onClick: () => setOpened(opened === id ? null : id),
  });
  const closeMobile = () => setMobile(false);
  return (
    <header
      className="site-bar"
      inert={!!auth}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        if (opened) {
          (opened === 'account' ? account : more).current.querySelector('button').focus();
          setOpened(null);
        } else if (mobile) closeMobile();
      }}
    >
      <div className="bar-inner">
        <div className="bar-start" inert={mobile}>
          <button
            type="button"
            className="bar-icon mobile-menu"
            aria-label="Ouvrir le menu"
            aria-expanded={mobile}
            aria-controls="main-navigation"
            onClick={() => setMobile(true)}
          >
            <Menu size={23} />
          </button>
          <a
            href="/"
            className="wordmark"
            aria-label="Clair, accueil"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              go('home');
            }}
          >
            <span className="brand-icon">
              <Fingerprint size={26} aria-hidden="true" />
            </span>
            clair<span className="brand-dot">.</span>
          </a>
        </div>
        <div
          className={'bar-navigation' + (mobile ? ' open' : '')}
          id="main-navigation"
          role={mobile ? 'dialog' : undefined}
          aria-label={mobile ? 'Navigation principale' : undefined}
          aria-modal={mobile || undefined}
        >
          {mobile && (
            <div className="drawer-heading">
              <strong>Navigation</strong>
              <button
                className="bar-icon mobile-close"
                aria-label="Fermer le menu"
                onClick={closeMobile}
              >
                <X size={21} />
              </button>
            </div>
          )}
          <nav aria-label="Navigation principale" className="primary-links">
            {primary.map(item)}
            <div className="bar-disclosure" ref={more}>
              <button
                {...disclosure('more')}
                className={
                  'nav-link' +
                  ([...secondary, ...help].some(([key]) => active(key)) ? ' is-active' : '')
                }
              >
                <Ellipsis aria-hidden="true" size={18} />
                Plus <ChevronDown size={15} aria-hidden="true" />
              </button>
              <div id="nav-more" className="bar-popover" hidden={opened !== 'more'}>
                {secondary.map(item)}
                {!user && <div className="bar-group">{profile}</div>}
                <div className="bar-group">{help.map(item)}</div>
              </div>
            </div>
          </nav>
          {mobile && (
            <div className="drawer-end">
              {user ? (
                <>
                  {item(['billing', CreditCard, 'Mon abonnement'])}
                  <button
                    className="nav-link"
                    aria-label="Ouvrir mon espace personnel"
                    onClick={() => go('account')}
                  >
                    <UserRound size={18} />
                    Espace personnel
                  </button>
                </>
              ) : (
                <button className="nav-link" onClick={() => go('login')}>
                  <UserRound size={18} />
                  Mon compte
                </button>
              )}
            </div>
          )}
        </div>
        {mobile && (
          <button
            className="bar-scrim"
            tabIndex={-1}
            aria-label="Fermer le menu en cliquant à l’extérieur"
            onClick={closeMobile}
          />
        )}
        <div className="bar-actions" inert={mobile}>
          <ThemeControl />
          {user ? (
            <div className="bar-disclosure" ref={account}>
              <button
                {...disclosure('account')}
                className="bar-profile"
                aria-label="Mon compte"
                title="Mon compte"
              >
                <span aria-hidden="true">{user.email[0].toUpperCase()}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              <div id="nav-account" className="bar-popover" hidden={opened !== 'account'}>
                {opened === 'account' && <div className="bar-identity">{user.email}</div>}
                {profile}
                <div className="bar-group">
                  <button
                    className="nav-link"
                    onClick={() => {
                      setOpened(null);
                      logout();
                    }}
                  >
                    <LogOut size={18} aria-hidden="true" />
                    Se déconnecter
                  </button>
                </div>
              </div>
            </div>
          ) : (
            !['login', 'register'].includes(page) && (
              <Button variant="small" onClick={() => go('login')}>
                Connexion
              </Button>
            )
          )}
        </div>
      </div>
    </header>
  );
}
