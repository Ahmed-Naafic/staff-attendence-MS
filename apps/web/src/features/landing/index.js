import { lazy } from 'react';
import { loadFresh } from '../../app/stale/staleBuild.js';

// Loaded on demand: the landing page's styles and art stay out of the signed-in application's bundle.
export const LandingPage = lazy(() => loadFresh(() => import('./LandingPage.jsx')));
