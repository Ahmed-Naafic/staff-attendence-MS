/*
 * Light and dark themes from shared tokens (src/theme/tokens.js). The preference — light (the
 * default), dark or the phone's setting — is saved on the device (key-value table) and applies on
 * the next start too. The account's theme is shared with the web app (src/theme/AccountThemeSync.js).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { brandedColors, fontFamilies } from '../branding/brandingTheme';
import { getDatabase, readValue, writeValue } from '../db/database';
import { getLanguage } from '../i18n';
import { themes } from './tokens';

export const THEME_PREFERENCES = ['system', 'light', 'dark'];
const KEY = 'theme.preference';

const ThemeContext = createContext({ colors: themes.light, preference: 'light', setPreference: () => {}, setBrand: () => {}, fonts: null });

/**
 * `fontsLoaded`: the approved fonts are ready (App.js); until then texts use the phone's font.
 * setBrand({ palettes, font }) applies the school's published branding (src/branding/BrandingProvider.js);
 * null restores EduTrack's.
 */
export function ThemeProvider({ children, openDatabase = getDatabase, fontsLoaded = false }) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState('light');
  const [brand, setBrandState] = useState(null);
  const setBrand = useCallback((next) => setBrandState(next && (next.palettes || next.font) ? next : null), []);

  useEffect(() => {
    let cancelled = false;
    openDatabase()
      .then((db) => readValue(db, KEY))
      .then((saved) => {
        if (!cancelled && THEME_PREFERENCES.includes(saved)) setPreferenceState(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [openDatabase]);

  const setPreference = useCallback(
    (next) => {
      if (!THEME_PREFERENCES.includes(next)) return;
      setPreferenceState(next);
      openDatabase()
        .then((db) => writeValue(db, KEY, next))
        .catch(() => {});
    },
    [openDatabase],
  );

  const scheme = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const value = useMemo(
    () => ({ colors: brandedColors(themes[scheme], brand?.palettes?.[scheme]), scheme, preference, setPreference, setBrand, fonts: fontsLoaded ? fontFamilies(brand?.font, getLanguage()) : null }),
    [scheme, preference, setPreference, setBrand, brand, fontsLoaded],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
