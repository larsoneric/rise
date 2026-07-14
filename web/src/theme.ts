import { createTheme } from "@mantine/core";
import { generateColors } from "@mantine/colors-generator";

/**
 * Color themes are a single baseColor expanded into a 10-shade Mantine palette
 * via @mantine/colors-generator — the same algorithm as mantine.dev/colors-generator
 * (architecture.md resolved decision 2026-07-14).
 *
 * M2 baseline: the "blue" theme's baseColor from content-packs/themes/color/blue.json.
 * In M5/M7, ThemeProvider fetches the athlete's chosen color theme and rebuilds
 * this palette from its baseColor at runtime.
 */
export const DEFAULT_BASE_COLOR = "#1d4ed8"; // themes/color/blue.json baseColor

export function buildTheme(baseColor: string = DEFAULT_BASE_COLOR) {
  return createTheme({
    primaryColor: "brand",
    defaultRadius: "lg",
    colors: {
      brand: generateColors(baseColor),
    },
  });
}

export const theme = buildTheme();
