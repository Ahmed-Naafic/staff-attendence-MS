import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router';
import { LogOut, UserRound } from 'lucide-react';
import { AppShell, Sidebar, Topbar, UserMenu } from '../../components/layout';
import { Button, EmptyState } from '../../components/ui';
import { useSession } from '../../features/auth/SessionProvider.jsx';
import { useApiData } from '../../hooks/useApiData.js';
import { apiRequest } from '../../lib/api.js';
import { useBranding } from '../../features/branding';
import { NotificationBell } from '../../features/notifications';
import { getNavigationForRole, getRoleProfile } from '../config/navigation.js';
import { DisplaySettingsProvider } from '../providers/DisplaySettingsProvider.jsx';
import NotFoundPage from '../router/NotFoundPage.jsx';
import { IosInstallHint, MOBILE_APP_NAME, useInstallMenuItem } from '../../pwa/PwaComponents.jsx';
import { sidebarName } from '../../features/branding/sidebarName.js';

import { t } from '../../i18n/index.js';
/**
 * The web application shell for the signed-in role: sidebar (role identity + navigation),
 * topbar (page context, theme toggle, user menu) and the routed page in the content area.
 * Pages render only their own content, starting with <PageContainer>.
 */
export default function RoleLayout() {
  const { user, signOut } = useSession();
  // The school's display name and logo (its published branding), else the platform name; the Super Admin keeps EduTrack's.
  const { displayName: platformName, shortName, loaded, logo, androidAppUrl } = useBranding();
  const navigate = useNavigate();
  const profile = getRoleProfile(user.role);
  // "Install app" (every signed-in role of every school): the web app or the phone app; adds an icon only, never any access.
  const install = useInstallMenuItem(platformName, androidAppUrl);
  const handleSignOut = async () => {
    try {
      await signOut();
    } finally {
      navigate('/login', { replace: true });
    }
  };
  const branchName = useAccountantBranchName(user);
  const allowed = useRouteAllowed(user.role);
  const pageTitle = usePageTitle();
  const title = allowed ? pageTitle : t('Page not found');
  useRouteAnnouncements(title, loaded ? platformName : null);

  if (!profile) {
    // e.g. STAFF, who use the mobile app. Owner/Manager navigation arrives in later phases.
    return (
      <main className="grid min-h-dvh place-items-center bg-page p-6">
        <EmptyState
          title={user.role === 'STAFF' ? t('Staff use the {name} phone app', { name: MOBILE_APP_NAME }) : t('No web workspace for this role yet')}
          description={
            user.role === 'STAFF'
              ? t('Check in and see your attendance in the mobile app. If you take fees for your branch, ask your School Owner to give you Fee Management access, then sign in here again.')
              : t('This account\'s role does not have web navigation in this version.')
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {install.item && (
                <Button variant="outline" leftIcon={install.item.icon} onClick={install.item.onSelect}>
                  {install.item.label}
                </Button>
              )}
              <Button variant="outline" onClick={handleSignOut}>
               {t('Sign out')}
              </Button>
            </div>
          }
        />
        {install.dialog}
      </main>
    );
  }

  return (
    <AppShell
      sidebar={
        <Sidebar
          // The saved platform name (EduTrack when unavailable); a blank line for the moment it loads.
          brand={{ title: loaded ? platformName : undefined, name: loaded ? sidebarName(platformName, shortName) : ' ', logoUrl: logo, subtitle: branchName ? t('{branchName} branch · {subtitle}', { branchName, subtitle: profile.subtitle }) : profile.subtitle }}
          roleLabel={profile.label}
          sections={getNavigationForRole(user.role)}
        />
      }
      topbar={
        <Topbar
          // The page header shows the title on wide screens; the topbar repeats it on
          // smaller screens where the header scrolls away.
          context={title && <span className="lg:hidden">{title}</span>}
          // School Owners, Managers and Accountants have a notification centre; Super Admins see their platform alerts.
          actions={['OWNER', 'MANAGER', 'ACCOUNTANT', 'SUPER_ADMIN'].includes(user.role) ? <NotificationBell role={user.role} /> : null}
          user={
            <UserMenu
              name={user.name}
              roleLabel={branchName ? `${profile.label} · ${branchName}` : profile.label}
              items={[
                { label: t('Profile'), icon: UserRound, onSelect: () => navigate('/profile') },
                ...(install.item ? [install.item] : []),
                { type: 'separator' },
                { label: t('Sign out'), icon: LogOut, onSelect: handleSignOut },
              ]}
            />
          }
        />
      }
    >
      {/* Dates in the pages use the platform time zone and formats (Platform Settings → General). */}
      <DisplaySettingsProvider enabled={user.role === 'SUPER_ADMIN'}>
        {allowed ? <Outlet /> : <NotFoundPage />}
      </DisplaySettingsProvider>
      {install.dialog}
      <IosInstallHint onShow={install.item.onSelect} />
    </AppShell>
  );
}

/**
 * An Accountant's branch name, for the sidebar and user menu (null for other roles, or until it loads).
 * The API decides the branch from the account; this is display only.
 */
function useAccountantBranchName(user) {
  const accountant = user.role === 'ACCOUNTANT';
  const { data } = useApiData(() => (accountant ? apiRequest('/accountant/branch') : Promise.resolve(null)), `workspace-branch|${user.id}|${user.role}`);
  return accountant ? (data?.branch?.name ?? null) : null;
}

/** Whether the role may open this page: routes that list `handle.roles` belong to those roles only. */
function useRouteAllowed(role) {
  const matches = useMatches();
  return matches.every((match) => !match.handle?.roles || match.handle.roles.includes(role));
}

/** Title of the deepest matched route that declares `handle.title`. */
function usePageTitle() {
  const matches = useMatches();
  return [...matches].reverse().find((match) => match.handle?.title)?.handle.title ?? null;
}

/**
 * Browser tab title: "<page> · <platform name>" (left as it is until the name has loaded).
 * On navigation to another section: move focus to the main
 * content, so keyboard and screen reader users start at the new page instead of the old link.
 * Moves within a section (e.g. /schools → /schools/:id opening a details panel) keep focus
 * where the page puts it, so closing the panel returns focus to the button that opened it.
 */
function useRouteAnnouncements(title, platformName) {
  const { pathname } = useLocation();
  const section = pathname.split('/')[1] ?? '';
  // Compare with the previous section rather than using a "first render" flag:
  // StrictMode re-runs effects on mount, which a flag would mistake for a navigation.
  const previousSection = useRef(section);

  useEffect(() => {
    if (platformName) document.title = title ? `${title} · ${platformName}` : platformName;
  }, [title, platformName]);

  useEffect(() => {
    if (previousSection.current === section) return;
    previousSection.current = section;
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [section]);
}
