import { useRef } from 'react';
import { Bell, Building2, CalendarCheck, CircleCheck, GraduationCap as CapIcon, LayoutDashboard, Layers, NotebookPen, School, UserRound, Users, Wallet } from 'lucide-react';
import { useBranding } from '../../branding';
import { usePointerTilt } from '../useLandingMotion.js';
import { EduTrackMark } from './LandingArt.jsx';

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
 * The hero picture: a real laptop (a CC0 photo, public/landing/laptop.webp: "Macbook Green Screen" by
 * ohrie on Flickr, cut out, its green screen blacked out) with the EduTrack Manager dashboard placed
 * exactly on its screen, as the app draws it (sample figures, the platform's name, translated labels,
 * the page's theme), on a soft glow, with two notification cards. It tilts gently with the pointer and
 * floats; decorative for screen readers.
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
        <div className="lp-device">
          <img className="lp-device__photo" src="/landing/laptop.webp" width="1034" height="814" alt="" decoding="async" fetchPriority="high" />
          <div className="lp-device__screen">
            <Dashboard name={platformName} logoUrl={logoUrl} />
          </div>
          <span className="lp-device__shadow" />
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
