import { useRef } from 'react';
import { Bell, Building2, CalendarCheck, CircleCheck, GraduationCap as CapIcon, LayoutDashboard, Layers, NotebookPen, School, UserRound, Users, Wallet } from 'lucide-react';
import { useBranding } from '../../branding';
import { usePointerTilt } from '../useLandingMotion.js';
import { BookStack, EduTrackMark, GraduationCap, SchoolBuilding } from './LandingArt.jsx';

import { t } from '../../../i18n/index.js';

/** Attendance of the week (Mon–Sat), in percent. */
const WEEK = [94, 91, 96, 89, 93, 97];
/** Recent payments (sample): student, class, amount. */
const PAYMENTS = [
  ['Hodan Ali', '7A', '$45.00'],
  ['Abdi Warsame', '5B', '$40.00'],
  ['Sagal Nuur', '8A', '$50.00'],
];

/**
 * The hero illustration: a laptop drawn like the real thing (aluminium lid, black glass bezel with its
 * camera, a reflection, the hinge, a keyboard deck with its keys and trackpad, the front lip and its
 * shadow) showing the EduTrack Manager dashboard as the app draws it (sample figures, the platform's
 * name, translated labels), with the graduation cap, books, the school and the glowing platform around
 * it. It tilts gently with the pointer and floats; decorative for screen readers.
 */
export function HeroScene() {
  const ref = useRef(null);
  usePointerTilt(ref, 6);
  const { platformName, logoUrl } = useBranding();
  return (
    <div ref={ref} className="lp-scene" aria-hidden="true">
      <div className="lp-scene__tilt">
        <span className="lp-glow lp-scene__glow-blue" />
        <span className="lp-glow lp-scene__glow-gold" />
        <div className="lp-art lp-art--school">
          <SchoolBuilding />
        </div>
        <div className="lp-platform">
          <span className="lp-platform__edge" />
          <span className="lp-platform__disc" />
          <span className="lp-platform__ring" />
        </div>
        <div className="lp-art lp-art--books">
          <BookStack />
        </div>
        <Laptop>
          <Dashboard name={platformName} logoUrl={logoUrl} />
        </Laptop>
        <div className="lp-art lp-art--cap">
          <GraduationCap />
        </div>
        <div className="lp-chip lp-chip--a">
          <CircleCheck />
          <span>
            <b>{t('Attendance')}</b> {t('taken')}
          </span>
        </div>
        <div className="lp-chip lp-chip--b">
          <CalendarCheck />
          <span>
            <b>{t('Mid-Term')}</b> {t('scheduled')}
          </span>
        </div>
      </div>
    </div>
  );
}

/* The keyboard: rows of key widths (1 = a letter key). */
const KEY_ROWS = [
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.2],
  [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.7],
  [1, 1, 1.2, 1.4, 5.6, 1.4, 1.2, 1, 1, 1],
];

/** A laptop: lid (aluminium shell, glass bezel, camera, screen with reflection), hinge, deck, lip, shadow. */
function Laptop({ children }) {
  return (
    <div className="lp-laptop">
      <div className="lp-laptop__lid">
        <div className="lp-laptop__bezel">
          <span className="lp-laptop__camera" />
          <div className="lp-laptop__screen">{children}</div>
        </div>
      </div>
      <div className="lp-laptop__body">
        <div className="lp-laptop__deck">
          <div className="lp-laptop__keys">
            {KEY_ROWS.map((row, r) => (
              <div key={r} className="lp-laptop__row">
                {row.map((w, k) => (
                  <span key={k} style={{ flexGrow: w }} />
                ))}
              </div>
            ))}
          </div>
          <span className="lp-laptop__pad" />
        </div>
        <span className="lp-laptop__lip" />
      </div>
      <span className="lp-laptop__shadow" />
    </div>
  );
}

/** The Manager dashboard as the app draws it: sidebar, top bar, greeting, KPI cards, fees, attendance, exams. */
function Dashboard({ name, logoUrl }) {
  const nav = [
    [LayoutDashboard, t('Dashboard')],
    [Building2, t('My Branch')],
    [UserRound, t('Staff')],
    [Users, t('Students')],
    [School, t('Classes')],
    [NotebookPen, t('Examinations')],
    [Wallet, t('Fees')],
  ];
  const kpis = [
    [Users, t('Students'), '1,248'],
    [UserRound, t('Staff'), '86'],
    [CapIcon, t('Classes'), '24'],
    [Layers, t('Sections'), '48'],
  ];
  return (
    <div className="lp-dash">
      <aside className="lp-dash__side">
        <div className="lp-dash__brand">
          <span className="lp-dash__mark">{logoUrl ? <img src={logoUrl} alt="" /> : <EduTrackMark />}</span>
          <span className="lp-dash__brand-name">{name}</span>
        </div>
        <span className="lp-dash__role">{t('Manager')}</span>
        <nav className="lp-dash__nav">
          {nav.map(([Icon, label], i) => (
            <span key={label} className={i === 0 ? 'is-active' : undefined}>
              <Icon />
              {label}
            </span>
          ))}
        </nav>
      </aside>
      <div className="lp-dash__main">
        <div className="lp-dash__top">
          <span className="lp-dash__bell">
            <Bell />
            <i />
          </span>
          <span className="lp-dash__avatar">AH</span>
        </div>
        <div className="lp-dash__body">
          <div className="lp-dash__hello">
            <b>{t('Good morning, {name}', { name: 'Amina' })}</b>
            <small>{t('Branch overview and daily operations.')}</small>
          </div>
          <div className="lp-dash__kpis">
            {kpis.map(([Icon, label, value]) => (
              <div key={label} className="lp-dash__card lp-kpi">
                <span className="lp-kpi__icon">
                  <Icon />
                </span>
                <span>
                  <small>{label}</small>
                  <b>{value}</b>
                </span>
              </div>
            ))}
          </div>
          <div className="lp-dash__panels">
            <div className="lp-dash__card">
              <header>{t('Fee Collection')}</header>
              <div className="lp-donut">
                <svg viewBox="0 0 42 42">
                  <circle cx="21" cy="21" r="15.9" fill="none" className="lp-donut__track" strokeWidth="5.5" />
                  <circle cx="21" cy="21" r="15.9" fill="none" className="lp-donut__value" strokeWidth="5.5" strokeDasharray="78 22" strokeDashoffset="25" strokeLinecap="round" />
                  <text x="21" y="23.6" textAnchor="middle">
                    78%
                  </text>
                </svg>
                <ul>
                  <li>
                    <i className="is-gold" />
                    {t('Collected')}
                  </li>
                  <li>
                    <i />
                    {t('Outstanding')}
                  </li>
                </ul>
              </div>
            </div>
            <div className="lp-dash__card">
              <header>
                {t('Attendance Today')}
                <em>94%</em>
              </header>
              <div className="lp-bars">
                {WEEK.map((h, i) => (
                  <span key={i} style={{ height: `${h - 25}%`, animationDelay: `${0.6 + i * 0.08}s` }} />
                ))}
              </div>
              <div className="lp-days">
                {[t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat')].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>
            </div>
            <div className="lp-dash__card">
              <header>{t('Examinations')}</header>
              <div className="lp-exams">
                {[
                  [t('Mid-Term'), 84],
                  [t('Monthly Test'), 100],
                ].map(([label, pct]) => (
                  <div key={label}>
                    <span>
                      {label}
                      <em>{pct}%</em>
                    </span>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="lp-dash__card lp-pay">
            <header>{t('Recent Payments')}</header>
            {PAYMENTS.map(([who, section, amount]) => (
              <div key={who}>
                <span className="lp-pay__who">{who}</span>
                <span className="lp-pay__class">{section}</span>
                <b>{amount}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
