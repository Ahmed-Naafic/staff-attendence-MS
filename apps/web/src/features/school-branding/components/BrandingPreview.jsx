import { useId, useMemo } from 'react';
import { Bell, BookOpen, CalendarCheck, FileText, LayoutDashboard, Receipt, Users, Wallet } from 'lucide-react';
import { dirOf, LANGUAGES, pick, translate } from '../../../i18n/index.js';
import { brandingCss } from '../brandingTheme.js';

/*
 * The live preview of a DRAFT branding (Super Admin editor). Everything is drawn inside one container
 * whose CSS variables come from the draft: the Super Admin platform around it keeps EduTrack's
 * branding. Mode (light/dark) and language (so/ar/en, Arabic right to left) are the preview's own.
 */

// EduTrack's status colours per mode (not branded): the preview sets them so its mode is independent of the page's.
const TONE_TEXT = { success: 'text-success-fg', warning: 'text-warning-fg', error: 'text-error-fg' };
const STATUS = {
  light: '--color-success:#16a36a;--color-success-soft:#d6f5e8;--color-success-fg:#0f6b45;--color-warning:#e0a21b;--color-warning-soft:#fdecc7;--color-warning-fg:#7a4f00;--color-error:#d0342f;--color-error-soft:#fee4e2;--color-error-fg:#b42318;--color-info:#2b7fc1;--color-info-soft:#e0f0fe;--color-info-fg:#0b4f82;--color-border-subtle:#eaeff4;--color-border-input:#7f8ea3;--color-fg-disabled:#9aa6b6;--color-fg-inverse:#ffffff;',
  dark: '--color-success:#22c07e;--color-success-soft:rgb(34 192 126 / 0.15);--color-success-fg:#5fe0a8;--color-warning:#f1b237;--color-warning-soft:rgb(241 178 55 / 0.16);--color-warning-fg:#f5c45e;--color-error:#f0605a;--color-error-soft:rgb(240 96 90 / 0.16);--color-error-fg:#ff9994;--color-info:#4b9ad4;--color-info-soft:rgb(75 154 212 / 0.16);--color-info-fg:#8cc3ec;--color-border-subtle:#102739;--color-border-input:#56708c;--color-fg-disabled:#4e5d70;--color-fg-inverse:#0d1932;',
};

export function BrandingPreview({ draft, palettes, logos, mode, lang }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const scope = `[data-brand-preview="${id}"]`;
  const css = useMemo(
    () => `${brandingCss({ palettes, font: draft.font }, { scope })}${scope}[data-preview-theme="light"]{${STATUS.light}}${scope}[data-preview-theme="dark"]{${STATUS.dark}}${scope}{font-family:var(--font-sans);color:var(--color-fg);background:var(--color-page);}`,
    [palettes, draft.font, scope],
  );
  const tr = (text, params) => translate(text, params, lang);
  const name = pick(draft.identity.displayName, lang) || tr('School name');
  const short = pick(draft.identity.shortName, lang) || name;
  const tagline = pick(draft.identity.tagline, lang);
  const logo = mode === 'dark' ? logos.logoDark || logos.logoLight : logos.logoLight;
  const Logo = ({ size = 'size-10' }) => (logo ? <img src={logo} alt="" className={`${size} object-contain`} /> : <span className={`grid ${size} place-items-center rounded-md bg-primary text-accent`}><BookOpen aria-hidden="true" className="size-5" /></span>);

  return (
    <div data-brand-preview={id} data-preview-theme={mode} dir={dirOf(lang)} lang={lang} className="overflow-hidden rounded-lg border border-border">
      <style>{css}</style>
      <p className="border-b border-border bg-muted px-4 py-2 text-caption text-fg-muted">
        {tr('Preview · {mode} · {language}', { mode: mode === 'dark' ? tr('Dark mode') : tr('Light mode'), language: LANGUAGES.find((l) => l.code === lang)?.nativeLabel })}
      </p>

      {/* Sign-in page */}
      <section aria-label={tr('Sign-in page')} className="grid place-items-center bg-page px-4 py-8">
        <div className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-border bg-surface p-6 shadow-medium">
          <div className="flex flex-col items-center gap-2 text-center">
            <Logo size="h-14 w-auto max-w-[60%]" />
            <h3 className="text-section-title text-fg">{name}</h3>
            {tagline && <p className="text-small text-fg-secondary">{tagline}</p>}
          </div>
          <label className="flex flex-col gap-1 text-small font-medium text-fg">
            {tr('Email or phone number')}
            <input readOnly value="amina@school.so" className="rounded-md border border-border-input bg-surface px-3 py-2 text-fg" />
          </label>
          <label className="flex flex-col gap-1 text-small font-medium text-fg">
            {tr('Password')}
            <input readOnly type="password" value="secret123" className="rounded-md border border-border-input bg-surface px-3 py-2 text-fg" />
          </label>
          <button type="button" className="rounded-md bg-primary-action px-4 py-2 font-semibold text-on-primary-action hover:bg-primary-action-hover">{tr('Sign in')}</button>
          <a href="#preview" onClick={(e) => e.preventDefault()} className="text-center text-small text-interactive underline">{tr('Forgot your password?')}</a>
        </div>
      </section>

      {/* Application: sidebar, navigation, dashboard, forms, tables, notifications */}
      <section aria-label={tr('Application')} className="flex min-h-[28rem] border-t border-border">
        <aside className="hidden w-56 shrink-0 flex-col gap-1 border-e border-border bg-sidebar p-3 sm:flex">
          <div className="mb-3 flex items-center gap-2 px-2">
            <Logo size="size-8" />
            <div className="min-w-0">
              <p className="truncate text-small font-semibold text-sidebar-fg-strong">{short}</p>
              <p className="text-caption text-sidebar-fg-muted">{tr('School Owner')}</p>
            </div>
          </div>
          {[
            [LayoutDashboard, tr('Dashboard'), true],
            [Users, tr('Students'), false],
            [CalendarCheck, tr('Attendance'), false],
            [Wallet, tr('Fee Management'), false],
            [FileText, tr('Reports'), false],
          ].map(([Icon, label, active], i) => (
            <span key={i} className={`relative flex items-center gap-2 rounded-md px-2 py-2 text-small ${active ? 'bg-sidebar-active font-medium text-sidebar-active-fg' : i === 1 ? 'bg-sidebar-hover text-sidebar-hover-fg' : 'text-sidebar-fg'}`}>
              {active && <span className="absolute inset-y-1 start-0 w-1 rounded-full bg-sidebar-active-bar" />}
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </span>
          ))}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-4 bg-page p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-page-title text-fg">{tr('Dashboard')}</h3>
            <span className="relative grid size-9 place-items-center rounded-md border border-border bg-surface text-fg-secondary">
              <Bell aria-hidden="true" className="size-4" />
              <span className="absolute -end-1 -top-1 grid size-4 place-items-center rounded-full bg-accent text-[10px] font-bold text-on-accent">3</span>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              [tr('Students'), '1,248', 'tile-navy'],
              [tr('Present today'), '96%', 'tile-gold'],
              [tr('Fees collected'), '$18,420', 'tile-navy'],
              [tr('Outstanding'), '$3,105', 'tile-gold'],
            ].map(([label, value, tile]) => (
              <div key={label} className="rounded-lg border border-border bg-surface p-3">
                <p className="text-caption text-fg-muted">{label}</p>
                <p className="text-section-title text-fg tabular-nums" dir="ltr">{value}</p>
                <span className={`mt-2 inline-block rounded px-1.5 py-0.5 text-caption font-medium ${tile === 'tile-navy' ? 'bg-tile-navy text-tile-navy-fg' : 'bg-tile-gold text-tile-gold-fg'}`}>{tr('This month')}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded-md bg-primary-action px-3 py-1.5 text-small font-semibold text-on-primary-action">{tr('Save changes')}</button>
            <button type="button" className="rounded-md bg-interactive px-3 py-1.5 text-small font-semibold text-on-interactive">{tr('Record payment')}</button>
            <button type="button" className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-small text-fg">{tr('Cancel')}</button>
            <button type="button" className="rounded-md bg-accent px-3 py-1.5 text-small font-semibold text-on-accent">{tr('Publish')}</button>
            <span className="rounded-md bg-accent-soft px-2 py-1 text-caption font-medium text-accent-fg">{tr('Accent label')}</span>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface">
              <p className="border-b border-border px-3 py-2 text-card-title text-fg">{tr('Students')}</p>
              <table className="w-full text-small">
                <thead>
                  <tr className="text-start text-fg-muted">
                    <th className="px-3 py-2 text-start font-medium">{tr('Name')}</th>
                    <th className="px-3 py-2 text-start font-medium">{tr('Class')}</th>
                    <th className="px-3 py-2 text-end font-medium">{tr('Balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[['Axmed Cali', 'Grade 5A', '$0.00', 'success'], ['فاطمة حسن', 'Grade 6B', '$45.00', 'warning'], ['Hodan Yusuf', 'Grade 4A', '$120.00', 'error']].map(([n, c, b, tone]) => (
                    <tr key={n} className="border-t border-border">
                      <td className="px-3 py-2 text-fg">{n}</td>
                      <td className="px-3 py-2 text-fg-secondary">{c}</td>
                      <td className={`px-3 py-2 text-end tabular-nums ${TONE_TEXT[tone]}`} dir="ltr">{b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3">
              <p className="text-card-title text-fg">{tr('Notifications')}</p>
              <div className="flex gap-2 rounded-md bg-interactive-soft p-2">
                <Bell aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-interactive" />
                <div>
                  <p className="text-small font-medium text-fg">{tr('Attendance not taken')}</p>
                  <p className="text-caption text-fg-secondary">{tr('Grade 5A has no attendance for this morning.')}</p>
                </div>
              </div>
              <label className="flex flex-col gap-1 text-small font-medium text-fg">
                {tr('Search students')}
                <input readOnly placeholder={tr('Name or student ID')} className="rounded-md border border-border-input bg-surface px-3 py-2 text-fg placeholder:text-fg-muted" />
              </label>
              <p className="text-small text-fg-muted">{tr('Muted helper text under a field.')}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Documents: receipt, invoice, report — as printed (always light, like paper) */}
      <section aria-label={tr('Documents')} className="grid grid-cols-1 gap-4 border-t border-border bg-muted p-4 lg:grid-cols-3">
        <Paper title={tr('Receipt')} icon={Receipt} logo={logos.logoLight} name={name} bar={palettes.light.primary}>
          <Row k={tr('Receipt No.')} v="RCP-2026-00042" />
          <Row k={tr('Student')} v="Axmed Cali" />
          <Row k={tr('Amount')} v="$25.00" />
          <Row k={tr('Covers')} v={tr('November')} />
        </Paper>
        <Paper title={tr('Student invoice')} icon={FileText} logo={logos.logoLight} name={name} bar={palettes.light.primary} heading>
          <Row k={tr('Invoice No.')} v="INV-2026-0107" />
          <Row k={tr('Period')} v={tr('September – November')} />
          <Row k={tr('Remaining balance')} v="$75.00" />
        </Paper>
        <Paper title={tr('Fee collection report')} icon={FileText} logo={logos.logoLight} name={name} bar={palettes.light.primary}>
          <Row k={tr('Expected')} v="$21,525.00" />
          <Row k={tr('Collected')} v="$18,420.00" />
          <Row k={tr('Collection rate')} v="85.6%" />
        </Paper>
      </section>
    </div>
  );
}

function Paper({ title, icon: Icon, logo, name, bar, heading = false, children }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-md bg-[#ffffff] text-[#0d1932] shadow-subtle" style={{ fontFamily: 'var(--font-sans)' }}>
      <div style={{ background: bar, height: 6 }} />
      <div className="flex items-center gap-2 px-3 pt-3">
        {logo ? <img src={logo} alt="" className="size-9 object-contain" /> : <Icon aria-hidden="true" className="size-6" />}
        <p className="text-small font-bold">{name}</p>
      </div>
      {heading ? <p className="mx-3 mt-2 rounded px-2 py-1 text-center text-caption font-bold text-[#ffffff]" style={{ background: bar }}>{title}</p> : <p className="px-3 pt-2 text-caption font-semibold text-[#5b6b80]">{title}</p>}
      <dl className="flex flex-col gap-1 p-3 text-caption">{children}</dl>
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div className="flex justify-between gap-2 border-b border-[#e6ecf3] pb-1">
      <dt className="text-[#5b6b80]">{k}</dt>
      <dd className="font-semibold" dir="auto">{v}</dd>
    </div>
  );
}
