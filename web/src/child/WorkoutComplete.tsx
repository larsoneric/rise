import { Link, useLocation } from "react-router-dom";
import { Badge, Button, Card, Container, Group, Stack, Text, Title } from "@mantine/core";
import { ACHIEVEMENT_ICONS } from "./Achievements";
import { useRiseTheme } from "../theme/ThemeProvider";

interface CompleteState {
  xpEarned?: number;
  title?: string;
  streak?: number;
  prs?: { exerciseSlug: string; value: number; previousBest: number }[];
  bonusXp?: { reason: string; amount: number }[];
  newAchievements?: { id: string; name: string; iconKey: string }[];
}

/** Completion celebration: base XP, PRs beaten, bonus XP, new badges, streak. */
export default function WorkoutCompletePage() {
  const { t } = useRiseTheme();
  const location = useLocation();
  const state = (location.state ?? {}) as CompleteState;
  const bonusTotal = (state.bonusXp ?? []).reduce((sum, b) => sum + b.amount, 0);

  return (
    <Container size="xs" py="xl">
      <Card padding="xl" radius="lg" withBorder ta="center">
        <Stack gap="sm" align="center">
          <Text fz={64}>🎉</Text>
          <Title order={1} fz="xl">
            {t("workout")} complete!
          </Title>
          {state.title && <Text c="dimmed">{state.title}</Text>}
          {typeof state.xpEarned === "number" && (
            <Text fz="xl" fw={800} c="yellow.7">
              +{state.xpEarned} XP
              {bonusTotal > 0 ? ` (+${bonusTotal} bonus)` : ""}
            </Text>
          )}

          {(state.prs ?? []).length > 0 && (
            <Stack gap={4}>
              {state.prs!.map((pr) => (
                <Badge key={pr.exerciseSlug} size="lg" variant="light" color="teal" leftSection="🏆">
                  New record: {pr.exerciseSlug.replaceAll("-", " ")}
                </Badge>
              ))}
            </Stack>
          )}

          {(state.newAchievements ?? []).length > 0 && (
            <Group gap="xs" justify="center">
              {state.newAchievements!.map((a) => (
                <Badge key={a.id} size="lg" variant="filled" leftSection={ACHIEVEMENT_ICONS[a.iconKey] ?? "🏅"}>
                  {a.name}
                </Badge>
              ))}
            </Group>
          )}

          {typeof state.streak === "number" && state.streak > 1 && (
            <Text fw={600}>🔥 {state.streak}-day streak — keep it rolling!</Text>
          )}

          <Text c="dimmed">Way to show up today. Rest up and come back strong.</Text>
          <Button component={Link} to="/" size="md" mt="sm">
            Back home
          </Button>
        </Stack>
      </Card>
    </Container>
  );
}
