import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ThemeSwitch } from './ThemeSwitch';

export default function RegistryShell({ pages, activePage, user, name, isDark, onTheme, onLogout, children }) {
  const role = user.role.charAt(0) + user.role.slice(1).toLowerCase();
  // The API sends roles in lower case ("student"), so compare case-insensitively.
  const isStudent = user.role.toUpperCase() === 'STUDENT';
  const pageLabel = (page) => page.id === 'students' && isStudent ? 'My profile' : page.label;

  const groupIds = pages.filter((p) => p.children).map((p) => p.id);

  const [expanded, setExpanded] = useState(() => {
    const initial = new Set();
    pages.forEach((page) => {
      if (page.children?.some((c) => c.id === activePage.id)) initial.add(page.id);
    });
    return initial;
  });

  // On mobile the nav is a horizontal strip — all groups must be expanded so
  // aria-hidden=false and tabIndex are correct (CSS alone can't fix AT state).
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 600px)');
    if (!mq) return; // JSDOM may return undefined
    const sync = (e) => { if (e.matches) setExpanded(new Set(groupIds)); };
    sync(mq);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleGroup(id) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <div className="registry-shell">
      <aside className="registry-rail">
        <Link to="/home" aria-label="XYZ University home" className="registry-brand">
          <img className="registry-logo" src="/brand/xyz-logo-128.png" alt="" width="44" height="44" />
          <span>XYZ University<small>Student Management</small></span>
        </Link>
        <nav aria-label="Academic workspace">
          {pages.map((page) => page.children ? (
            <div key={page.id} className="registry-nav-group">
              <button
                type="button"
                className={`registry-nav-group-toggle${expanded.has(page.id) ? ' open' : ''}`}
                aria-expanded={expanded.has(page.id)}
                onClick={() => toggleGroup(page.id)}
              >
                {page.icon}
                <span>{page.label}</span>
                <svg className="registry-nav-chevron" width="11" height="11" viewBox="0 0 11 11" aria-hidden="true" fill="none">
                  <path d="M2 3.5l3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              <div className={`registry-nav-children${expanded.has(page.id) ? ' open' : ''}`} aria-hidden={!expanded.has(page.id)}>
                {page.children.map((child) => (
                  <Link key={child.id} to={child.path} className="registry-nav-child"
                    tabIndex={expanded.has(page.id) ? undefined : -1}
                    aria-current={activePage.id === child.id ? 'page' : undefined}>
                    <span>{child.label}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <Link key={page.id} to={page.path} aria-current={activePage.id === page.id || page.activeIds?.includes(activePage.id) ? 'page' : undefined}>
              {page.icon}<span>{pageLabel(page)}</span>
            </Link>
          ))}
        </nav>
        <div className="registry-account">
          <div className="registry-person"><span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span><div><strong>{name}</strong><small>{role} account{isStudent && ' • Student view'}</small></div></div>
          <div className="registry-actions">
            <ThemeSwitch isDark={isDark} onToggle={onTheme} aria-label="Dark mode" className="registry-theme-switch" />
            <button type="button" onClick={onLogout}>Log out</button>
          </div>
        </div>
      </aside>
      <div className="registry-body">
        <header className="registry-bar">
          <span>Workspace <b aria-hidden="true">/</b> <strong>{pageLabel(activePage)}</strong></span>
          <time>{new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())}</time>
        </header>
        <main className="registry-content">{children}</main>
      </div>
    </div>
  );
}
