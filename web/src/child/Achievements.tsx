import { useEffect, useState } from "react";
import { Badge, Card, Center, Loader, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { api, type AchievementBadge } from "../api";
import { useRiseTheme } from "../theme/ThemeProvider";
import ChildShell from "./ChildShell";

export const ACHIEVEMENT_ICONS: Record<string, string> = {
  star: "⭐",
  flame: "🔥",
  dumbbell: "🏋️",
  trophy: "🏆",
  medal: "🏅",
  "checkered-flag": "🏁",
  compass: "🧭",
  shield: "🛡️",
  heart: "❤️",
};

/** The badge case: every achievement, earned ones lit up, locked ones dimmed. */
export default function AchievementsPage() {
  const { athleteId } = useRiseTheme();
  const [badges, setBadges] = useState<AchievementBadge[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!athleteId) return;
    api.getAchievements(athleteId).then(setBadges).catch((e: Error) => setError(e.message));
  }, [athleteId]);

  if (!athleteId) {
    return (
      <ChildShell>
        <Text c="dimmed" ta="center">
          Pick your profile on Home first.
        </Text>
      </ChildShell>
    );
  }

  const earnedCount = badges?.filter((b) => b.earned).length ?? 0;

  return (
    <ChildShell>
      <Stack gap="md">
        <div>
          <Title order={1} fz="xl">
            Badge case
          </Title>
          {badges && (
            <Text c="dimmed" fz="sm">
              {earnedCount} of {badges.length} earned
            </Text>
          )}
        </div>
        {error && <Text c="red">{error}</Text>}
        {!badges && !error && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {badges && (
          <SimpleGrid cols={2}>
            {badges.map((b) => (
              <Card
                key={b.id}
                padding="md"
                radius="lg"
                withBorder
                ta="center"
                style={b.earned ? undefined : { opacity: 0.45, filter: "grayscale(1)" }}
              >
                <Text fz={36} lh={1.2}>
                  {ACHIEVEMENT_ICONS[b.iconKey] ?? "🏅"}
                </Text>
                <Text fw={700} fz="sm">
                  {b.name}
                </Text>
                <Text fz="xs" c="dimmed" mb={6}>
                  {b.description}
                </Text>
                {b.earned ? (
                  <Badge variant="light" color="teal" size="sm">
                    {b.earnedAt ? new Date(b.earnedAt).toLocaleDateString() : "earned"}
                  </Badge>
                ) : (
                  <Badge variant="outline" color="gray" size="sm">
                    🔒 locked
                  </Badge>
                )}
              </Card>
            ))}
          </SimpleGrid>
        )}
      </Stack>
    </ChildShell>
  );
}
