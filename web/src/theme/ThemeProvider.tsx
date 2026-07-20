/**
 * RiseThemeProvider — owns the MantineProvider and swaps its palette per athlete:
 * the selected athlete's preferences.colorThemeId picks a color theme, whose
 * baseColor is expanded into the 10-shade Mantine palette (colors-generator).
 * Light/dark mode rides Mantine's color-scheme system (auto = prefers-color-scheme,
 * manual override persisted device-locally by Mantine itself).
 * Sport terminology comes from the sport theme (single-sport baseline: first theme).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { MantineProvider } from "@mantine/core";
import { api, type Athlete, type ColorTheme, type Sport, type SportTheme } from "../api";
import { buildTheme, DEFAULT_BASE_COLOR } from "../theme";

/** iconSetKey -> display emoji (content adds sports; unknown sets fall back). */
const SPORT_ICONS: Record<string, string> = { baseball: "⚾", soccer: "⚽" };

interface RiseThemeContext {
  athleteId: string | null;
  athlete: Athlete | null;
  colorThemes: ColorTheme[];
  sportThemes: SportTheme[];
  selectAthlete: (id: string | null) => void;
  refreshAthlete: () => void;
  /** terminology lookup for the athlete's PRIMARY sport (most recent active assignment):
   *  t("workout") -> e.g. "Training Session" (falls back to the key, capitalized) */
  t: (term: string) => string;
  /** per-sport icon for cards — mixed-sport days stay legible */
  iconForSport: (sportId: string | null | undefined) => string;
}

const Ctx = createContext<RiseThemeContext | null>(null);

export function useRiseTheme(): RiseThemeContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRiseTheme outside RiseThemeProvider");
  return ctx;
}

export function athletePreferences(athlete: Athlete | null): Record<string, unknown> {
  if (!athlete?.preferences) return {};
  try {
    return JSON.parse(athlete.preferences);
  } catch {
    return {};
  }
}

export default function RiseThemeProvider({ children }: { children: React.ReactNode }) {
  const [athleteId, setAthleteId] = useState<string | null>(() => localStorage.getItem("rise.athleteId"));
  const [athlete, setAthlete] = useState<Athlete | null>(null);
  const [colorThemes, setColorThemes] = useState<ColorTheme[]>([]);
  const [sportThemes, setSportThemes] = useState<SportTheme[]>([]);
  const [sports, setSports] = useState<Sport[]>([]);
  const [primarySportId, setPrimarySportId] = useState<string | null>(null);

  useEffect(() => {
    api.getColorThemes().then(setColorThemes).catch(() => setColorThemes([]));
    api.getSportThemes().then(setSportThemes).catch(() => setSportThemes([]));
    api.getSports().then(setSports).catch(() => setSports([]));
  }, []);

  const refreshAthlete = useCallback(() => {
    if (!athleteId) {
      setAthlete(null);
      setPrimarySportId(null);
      return;
    }
    api
      .getAthlete(athleteId)
      .then(setAthlete)
      .catch(() => setAthlete(null)); // stale/deleted id -> fall back to defaults
    // primary sport = most recent ACTIVE assignment's sport (resolved decision, M7)
    api
      .getAssignments(athleteId)
      .then((assignments) => {
        const active = assignments.find((a) => a.status === "active");
        setPrimarySportId(active?.program.sportId ?? null);
      })
      .catch(() => setPrimarySportId(null));
  }, [athleteId]);

  useEffect(refreshAthlete, [refreshAthlete]);

  const selectAthlete = useCallback((id: string | null) => {
    if (id) localStorage.setItem("rise.athleteId", id);
    else localStorage.removeItem("rise.athleteId");
    setAthleteId(id);
  }, []);

  const theme = useMemo(() => {
    const hueId = athletePreferences(athlete).colorThemeId as string | undefined;
    const colorTheme = colorThemes.find((c) => c.id === hueId);
    return buildTheme(colorTheme?.baseColor ?? DEFAULT_BASE_COLOR);
  }, [athlete, colorThemes]);

  const themeForSport = useCallback(
    (sportId: string | null | undefined): SportTheme | undefined => {
      const sport = sports.find((s) => s.id === sportId);
      return sportThemes.find((st) => st.id === sport?.sportThemeId);
    },
    [sports, sportThemes],
  );

  const t = useCallback(
    (term: string) => {
      const terminology = (themeForSport(primarySportId) ?? sportThemes[0])?.terminology ?? {};
      return terminology[term] ?? term.charAt(0).toUpperCase() + term.slice(1);
    },
    [themeForSport, primarySportId, sportThemes],
  );

  const iconForSport = useCallback(
    (sportId: string | null | undefined) => {
      const iconSetKey = themeForSport(sportId)?.iconSetKey;
      return (iconSetKey && SPORT_ICONS[iconSetKey]) || "🏅";
    },
    [themeForSport],
  );

  const value = useMemo(
    () => ({ athleteId, athlete, colorThemes, sportThemes, selectAthlete, refreshAthlete, t, iconForSport }),
    [athleteId, athlete, colorThemes, sportThemes, selectAthlete, refreshAthlete, t, iconForSport],
  );

  return (
    <Ctx.Provider value={value}>
      <MantineProvider theme={theme} defaultColorScheme="auto">
        {children}
      </MantineProvider>
    </Ctx.Provider>
  );
}
