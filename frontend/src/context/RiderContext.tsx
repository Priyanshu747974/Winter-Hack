import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  clearStoredSession,
  getStoredRiderId,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredSession,
} from '../api/client';
import { riderApi } from '../api/services/riderApi';
import type { Language, RiderOut } from '../api/types';
import { TRANSLATIONS, type Translations } from '../constants/i18n';
import { clearActiveRoute } from '../utils/activeRoute';

export interface ActiveLocation {
  name: string;
  lat: number;
  lon: number;
  zoneId?: string | null;
}

interface RiderContextValue {
  rider: RiderOut | null;
  riderId: string | null;
  hasToken: boolean;
  isLoadingRider: boolean;
  authNotice: string | null;
  language: Language;
  selectedZoneId: string;
  activeLocation: ActiveLocation | null;
  t: Translations;
  setLanguage: (lang: Language) => void;
  setSelectedZoneId: (zoneId: string) => void;
  setActiveLocation: (loc: ActiveLocation | null) => void;
  saveAuthenticatedRider: (rider: RiderOut, token: string) => void;
  updateRiderProfile: (rider: RiderOut) => void;
  updateTokenOnly: (riderId: string, token: string) => void;
  clearAuthNotice: () => void;
  logout: () => void;
  refreshRider: () => Promise<void>;
}

const RiderContext = createContext<RiderContextValue | null>(null);

const PREFS_ZONE_KEY = 'nr_selected_zone';
const PREFS_LOC_KEY = 'nr_active_location';
const PREFS_LANG_KEY = 'nr_language';

function readStoredLocation(): ActiveLocation | null {
  try {
    const raw = localStorage.getItem(PREFS_LOC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveLocation>;
    if (
      typeof parsed?.name === 'string' &&
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lon === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      return {
        name: parsed.name,
        lat: parsed.lat,
        lon: parsed.lon,
        zoneId: typeof parsed.zoneId === 'string' ? parsed.zoneId : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function RiderProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [riderId, setRiderId] = useState<string | null>(() => getStoredRiderId());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getStoredToken()));
  const [rider, setRider] = useState<RiderOut | null>(null);
  const [isLoadingRider, setIsLoadingRider] = useState<boolean>(() => Boolean(getStoredRiderId()));
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(PREFS_LANG_KEY);
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  const [selectedZoneId, setSelectedZoneIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(PREFS_ZONE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [activeLocation, setActiveLocationState] = useState<ActiveLocation | null>(() =>
    readStoredLocation(),
  );

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(PREFS_LANG_KEY, lang);
    } catch {
      // ignore
    }
  }, []);

  const setSelectedZoneId = useCallback((zoneId: string) => {
    setSelectedZoneIdState(zoneId);
    try {
      localStorage.setItem(PREFS_ZONE_KEY, zoneId);
    } catch {
      // ignore
    }
  }, []);

  const setActiveLocation = useCallback(
    (loc: ActiveLocation | null) => {
      setActiveLocationState(loc);
      try {
        if (loc) {
          localStorage.setItem(PREFS_LOC_KEY, JSON.stringify(loc));
        } else {
          localStorage.removeItem(PREFS_LOC_KEY);
        }
      } catch {
        // ignore
      }
      if (loc?.zoneId) {
        setSelectedZoneId(loc.zoneId);
      } else if (loc === null) {
        setSelectedZoneId('');
      }
    },
    [setSelectedZoneId],
  );

  const refreshRider = useCallback(async () => {
    const id = getStoredRiderId();
    if (!id) {
      setRider(null);
      setIsLoadingRider(false);
      return;
    }
    setIsLoadingRider(true);
    try {
      const data = await riderApi.getRider(id);
      setRider(data);
      if (data.home_zone_id && !selectedZoneId) {
        setSelectedZoneId(data.home_zone_id);
      }
    } catch {
      // Keep stored ID so user can retry when connection returns
    } finally {
      setIsLoadingRider(false);
    }
  }, [selectedZoneId, setSelectedZoneId]);

  useEffect(() => {
    void refreshRider();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearStoredSession();
      setHasToken(false);
      setRider(null);
      setRiderId(null);
      setAuthNotice('Your session has expired. Please sign in again.');
    });
    return () => registerUnauthorizedHandler(null);
  }, []);

  const saveAuthenticatedRider = useCallback(
    (nextRider: RiderOut, token: string) => {
      setStoredSession(nextRider.id, token);
      setRider(nextRider);
      setRiderId(nextRider.id);
      setHasToken(true);
      setAuthNotice(null);
      setLanguage(nextRider.language);
      if (nextRider.home_zone_id) {
        setSelectedZoneId(nextRider.home_zone_id);
      }
      queryClient.invalidateQueries();
    },
    [queryClient, setLanguage, setSelectedZoneId],
  );

  const updateRiderProfile = useCallback(
    (nextRider: RiderOut) => {
      setRider(nextRider);
      setLanguage(nextRider.language);
    },
    [setLanguage],
  );

  const updateTokenOnly = useCallback(
    (nextRiderId: string, token: string) => {
      setStoredSession(nextRiderId, token);
      setRiderId(nextRiderId);
      setHasToken(true);
      setAuthNotice(null);
      queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const logout = useCallback(() => {
    const token = getStoredToken();
    clearStoredSession();
    clearActiveRoute();
    if (token) void riderApi.logoutRider(token).catch(() => undefined);
    setRider(null);
    setRiderId(null);
    setHasToken(false);
    setAuthNotice(null);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<RiderContextValue>(
    () => ({
      rider,
      riderId,
      hasToken,
      isLoadingRider,
      authNotice,
      language,
      selectedZoneId,
      activeLocation,
      t: TRANSLATIONS[language],
      setLanguage,
      setSelectedZoneId,
      setActiveLocation,
      saveAuthenticatedRider,
      updateRiderProfile,
      updateTokenOnly,
      clearAuthNotice,
      logout,
      refreshRider,
    }),
    [
      rider,
      riderId,
      hasToken,
      isLoadingRider,
      authNotice,
      language,
      selectedZoneId,
      activeLocation,
      setLanguage,
      setSelectedZoneId,
      setActiveLocation,
      saveAuthenticatedRider,
      updateRiderProfile,
      updateTokenOnly,
      clearAuthNotice,
      logout,
      refreshRider,
    ],
  );

  return <RiderContext.Provider value={value}>{children}</RiderContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRider(): RiderContextValue {
  const ctx = useContext(RiderContext);
  if (!ctx) throw new Error('useRider must be used within RiderProvider');
  return ctx;
}
