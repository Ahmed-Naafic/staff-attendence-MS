import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { groupChildren, isWithin } from './groupChildren.js';
import { flattenLinks, searchLinks, SEARCH_FROM } from './navSearch.js';
import { BookOpen, ChevronDown, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { Tooltip } from '../ui/Tooltip.jsx';
import { useDialog } from '../ui/useDialog.js';
import { useAppShell } from './AppShell.jsx';
import { LanguageSwitcher } from './LanguageSwitcher.jsx';

import { t } from '../../i18n/index.js';
/**
 * Sidebar (same background as the page) showing the product, the signed-in role and the navigation.
 * Role-agnostic: pass the sections for the current role.
 *
 * brand:    { name, subtitle, logo?, logoUrl? } (logoUrl: an image, shown instead of logo) e.g. { name: 'EduTrack', subtitle: 'Platform Administrator' }
 * roleLabel: string                           e.g. 'Super Admin'
 * sections: [{ label?, items: [{ to, label, icon, end? } | { id, label, icon, children: [link] }] }]
 *           A group opens and closes; it is open while one of its pages is shown. When the sidebar
 *           is collapsed to icons, a group's pages show as icons of their own.
 */
export function Sidebar({ brand, roleLabel, sections, footer }) {
  const { collapsed, toggleCollapsed, mobileNavOpen, closeMobileNav } = useAppShell();
  const dialogProps = useDialog({ open: mobileNavOpen, onClose: closeMobileNav });

  return (
    <>
      {/* Desktop */}
      <aside
        className={cn(
          'sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-e border-sidebar-border bg-sidebar text-sidebar-fg [--color-focus:var(--color-sidebar-focus)] transition-[width] duration-200 lg:flex',
          collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
        )}
      >
        <SidebarContent brand={brand} roleLabel={roleLabel} sections={sections} footer={footer} collapsed={collapsed} />
        <div className="border-t border-sidebar-border p-3">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
            aria-expanded={!collapsed}
            className={cn(
              'flex h-9 w-full items-center gap-3 rounded-md px-3 text-small text-sidebar-fg-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-hover-fg',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-[1.125rem]" />
            ) : (
              <>
                <PanelLeftClose aria-hidden="true" className="size-[1.125rem]" />
               {t('Collapse')}
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Tablet and phone: overlay panel */}
      <dialog
        {...dialogProps}
        aria-label={t('Navigation')}
        className={cn(
          'my-0 me-auto ms-0 h-dvh max-h-none w-72 max-w-[85vw] flex-col border-0 bg-sidebar p-0 text-sidebar-fg [--color-focus:var(--color-sidebar-focus)] open:flex lg:hidden',
          'transition-transform duration-200 starting:open:-translate-x-full rtl:starting:open:translate-x-full',
        )}
      >
        <button
          type="button"
          onClick={closeMobileNav}
          aria-label={t('Close navigation')}
          className="absolute top-4 end-3 grid size-8 place-items-center rounded-md text-sidebar-fg-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-hover-fg"
        >
          <X aria-hidden="true" className="size-[1.125rem]" />
        </button>
        <SidebarContent
          brand={brand}
          roleLabel={roleLabel}
          sections={sections}
          footer={footer}
          onNavigate={closeMobileNav}
        />
        {/* Phones: the top bar has no room for the language picker, so it lives here. */}
        <div className="border-t border-sidebar-border px-5 py-3 sm:hidden">
          <LanguageSwitcher className="text-sidebar-fg-muted" />
        </div>
      </dialog>
    </>
  );
}

function SidebarContent({ brand, roleLabel, sections, footer, collapsed = false, onNavigate }) {
  const Logo = brand.logo;
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // One menu open at a time: the one holding the current page, or the one last opened.
  const activeGroup = sections
    .flatMap((s) => s.items)
    .find((item) => item.children?.some((c) => isWithin(pathname, c.to)));
  const activeKey = activeGroup ? groupKey(activeGroup) : null;
  const [openGroup, setOpenGroup] = useState(activeKey);
  // Opening one of its pages (a link elsewhere, the back button) opens its menu and closes the others.
  useEffect(() => {
    if (activeKey) setOpenGroup(activeKey);
  }, [activeKey]);

  // The current page stays in sight: a long menu scrolls to it (only as far as needed), again when the
  // menu's height changes (the school's logo and name load after the first paint).
  const navRef = useRef(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    const reveal = () => nav.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
    reveal();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [pathname, openGroup]);

  const links = useMemo(() => flattenLinks(sections), [sections]);
  const searchable = links.length >= SEARCH_FROM;
  const [query, setQuery] = useState('');
  const results = searchable && !collapsed && query.trim() ? searchLinks(links, query) : null;
  const navigated = () => {
    setQuery('');
    onNavigate?.();
  };
  const openFirstResult = () => {
    if (!results?.length) return;
    navigate(results[0].to);
    navigated();
  };

  return (
    <>
      <div className={cn('flex items-center gap-3 px-5 pt-6 pb-5', collapsed && 'justify-center px-0')}>
        <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-accent/50 bg-primary text-accent">
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="size-8 object-contain" /> : Logo ? <Logo aria-hidden="true" className="size-6" /> : <BookOpen aria-hidden="true" className="size-5" />}
        </span>
        {!collapsed && (
          <div className="flex min-w-0 flex-col items-start">
            {/* Long names wrap (even a single long word) instead of widening the sidebar. */}
            {/* A long school name is shown by its short name; the full name is the tooltip. */}
            <span className="max-w-full text-section-title text-sidebar-fg-strong wrap-anywhere" title={brand.title && brand.title !== brand.name ? brand.title : undefined}>{brand.name}</span>
            {brand.subtitle && <span className="text-caption text-sidebar-fg-muted">{brand.subtitle}</span>}
            {roleLabel && (
              <span className="mt-1.5 rounded-sm border border-accent/60 px-1.5 py-px text-caption font-medium text-sidebar-badge-fg">
                {roleLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {searchable && !collapsed && <PageSearch query={query} onChange={setQuery} onSubmit={openFirstResult} />}

      <nav
        ref={navRef}
        aria-label={t('Main')}
        // Collapsed: no scroll container, so the icon tooltips can extend past the sidebar.
        className={cn('flex flex-1 flex-col gap-4 px-3 pb-4', collapsed ? 'overflow-visible' : 'overflow-y-auto')}
      >
        {results ? (
          <SearchResults results={results} onNavigate={navigated} />
        ) : (
          sections.map((section, index) => (
            <div
              key={section.label ?? index}
              className={cn('flex flex-col gap-1', index > 0 && 'border-t border-sidebar-border pt-4')}
            >
              {section.label && !collapsed && (
                <p className="px-3 pb-1 text-caption font-semibold tracking-wide text-sidebar-fg-muted uppercase">
                  {section.label}
                </p>
              )}
              <ul className="flex flex-col gap-1">
                {section.items.map((item) =>
                  item.children ? (
                    <SidebarGroup
                      key={groupKey(item)}
                      group={item}
                      collapsed={collapsed}
                      open={openGroup === groupKey(item)}
                      onToggle={() => setOpenGroup((current) => (current === groupKey(item) ? null : groupKey(item)))}
                      onNavigate={onNavigate}
                    />
                  ) : (
                    <li key={item.to}>
                      <SidebarLink item={item} collapsed={collapsed} onNavigate={onNavigate} />
                    </li>
                  ),
                )}
              </ul>
            </div>
          ))
        )}
      </nav>

      {footer && !collapsed && <div className="border-t border-sidebar-border p-4">{footer}</div>}
    </>
  );
}

const groupKey = (group) => group.id ?? group.label;

/** "Find a page": filters every link of the menu as you type; Enter opens the first match, Escape clears. */
function PageSearch({ query, onChange, onSubmit }) {
  return (
    <form
      role="search"
      className="px-3 pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-sidebar-fg-muted" />
      <input
        type="search"
        aria-label={t('Find a page')}
        placeholder={t('Find a page…')}
        value={query}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            onChange('');
          }
        }}
        // A faint tint of the sidebar's own text colour: readable on EduTrack's navy sidebar and on a
        // school's branded (possibly light) one, whose hover colour may be a solid fill.
        className="h-9 w-full rounded-md border border-sidebar-border bg-[color-mix(in_srgb,var(--color-sidebar-fg)_7%,transparent)] ps-9 pe-3 text-small text-sidebar-fg-strong placeholder:text-sidebar-fg-muted [&::-webkit-search-cancel-button]:hidden"
      />
      </div>
    </form>
  );
}

function SearchResults({ results, onNavigate }) {
  if (results.length === 0) {
    return (
      <p role="status" className="px-3 py-2 text-small text-sidebar-fg-muted">
        {t('No pages match your search.')}
      </p>
    );
  }
  return (
    <ul aria-label={t('Matching pages')} className="flex flex-col gap-1">
      {results.map((link) => (
        <li key={link.to}>
          <SidebarLink item={link} hint={link.group} onNavigate={onNavigate} />
        </li>
      ))}
    </ul>
  );
}

function SidebarGroup({ group, collapsed, open, onToggle, onNavigate }) {
  const { pathname } = useLocation();
  const active = group.children.some((c) => isWithin(pathname, c.to));
  const children = groupChildren(group.children, pathname);
  const listId = useId();

  if (collapsed) {
    // Icons only: no room for a sub-menu, so each page keeps its own icon (and its tooltip).
    return children.map((child) => (
      <li key={child.to}>
        <SidebarLink item={child} collapsed onNavigate={onNavigate} />
      </li>
    ));
  }
  const Icon = group.icon;
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          'group/item relative flex h-10 w-full items-center gap-3 rounded-md px-3 text-body font-medium transition-colors',
          active && !open ? 'bg-sidebar-active text-sidebar-active-fg' : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-hover-fg',
        )}
      >
        {Icon && <Icon aria-hidden="true" className="size-[1.125rem] shrink-0" />}
        <span className="flex-1 truncate text-start">{group.label}</span>
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 transition-transform duration-200', active && !open ? 'text-current' : 'text-sidebar-fg-muted group-hover/item:text-current', open && 'rotate-180')} />
      </button>
      <ul id={listId} hidden={!open} className="mt-1 ms-5 flex flex-col gap-1 border-s border-sidebar-border ps-2">
        {children.map((child) => (
          <li key={child.to}>
            <SidebarLink item={child} onNavigate={onNavigate} nested />
          </li>
        ))}
      </ul>
    </li>
  );
}

/** hint: the menu a search result sits in, shown after its name (Fees, Examinations…). */
function SidebarLink({ item, collapsed, onNavigate, nested = false, hint }) {
  const Icon = item.icon;
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      aria-label={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'relative flex h-10 items-center gap-3 rounded-md px-3 text-body font-medium transition-colors',
          nested && 'h-9 text-small',
          collapsed && 'justify-center px-0',
          isActive
            ? 'bg-sidebar-active text-sidebar-active-fg before:absolute before:inset-y-2 before:start-0 before:w-[3px] before:rounded-pill before:bg-sidebar-active-bar'
            : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-hover-fg',
        )
      }
    >
      {Icon && <Icon aria-hidden="true" className="size-[1.125rem] shrink-0" />}
      {!collapsed && <span className="truncate">{item.label}</span>}
      {hint && <span className="ms-auto shrink-0 text-caption font-normal opacity-75">{hint}</span>}
    </NavLink>
  );

  return collapsed ? (
    <Tooltip content={item.label} placement={document.documentElement.dir === 'rtl' ? 'left' : 'right'}>
      {link}
    </Tooltip>
  ) : (
    link
  );
}
