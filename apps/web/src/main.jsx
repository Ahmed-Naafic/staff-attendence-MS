import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
// Approved fonts for Somali, English and Arabic (docs/branding/branding.md → Fonts).
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/500.css';
import '@fontsource/noto-sans/600.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import { dirOf, getLanguage } from './i18n/index.js';
import AppRouter from './app/router/AppRouter.jsx';
import { ThemeProvider } from './app/providers/ThemeProvider.jsx';
import { SessionProvider } from './features/auth/SessionProvider.jsx';
import { BrandingProvider } from './features/branding';
import './index.css';
import { registerServiceWorker, watchInstall } from './pwa/pwaState.js';
import { PwaUpdateBanner } from './pwa/PwaComponents.jsx';
import { watchStaleBuild } from './app/stale/staleBuild.js';

// Installable web app (docs/pwa.md): the install offer is caught as early as possible; the service
// worker (static files only, never /api) runs in production builds only.
// A tab left open across a deploy reloads onto the new build (app/stale/staleBuild.js).
watchStaleBuild();
watchInstall();
registerServiceWorker({ enabled: import.meta.env.PROD });

// The page's language and direction (Arabic: right to left) before anything renders.
document.documentElement.lang = getLanguage();
document.documentElement.dir = dirOf(getLanguage());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider>
      <BrandingProvider>
        <SessionProvider>
          <AppRouter />
          <PwaUpdateBanner />
        </SessionProvider>
      </BrandingProvider>
    </ThemeProvider>
  </StrictMode>,
);
