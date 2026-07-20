import { SegmentedControl, useMantineColorScheme } from "@mantine/core";

/**
 * Light/dark/system toggle — a device/viewing preference, persisted locally by
 * Mantine's color-scheme manager (deliberately NOT an athlete/DB field, and
 * fully independent of the per-athlete hue).
 */
export default function ModeToggle() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <SegmentedControl
      size="xs"
      value={colorScheme}
      onChange={(v) => setColorScheme(v as "light" | "dark" | "auto")}
      data={[
        { value: "light", label: "☀️" },
        { value: "dark", label: "🌙" },
        { value: "auto", label: "Auto" },
      ]}
      aria-label="Color mode"
    />
  );
}
