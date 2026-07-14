import { Link, useLocation } from "react-router-dom";
import { Button, Card, Container, Stack, Text, Title } from "@mantine/core";

/** Completion / celebration screen (fuller gamification arrives with M4/M5). */
export default function WorkoutCompletePage() {
  const location = useLocation();
  const state = (location.state ?? {}) as { xpEarned?: number; title?: string };

  return (
    <Container size="xs" py="xl">
      <Card padding="xl" radius="lg" withBorder ta="center">
        <Stack gap="sm" align="center">
          <Text fz={64}>🎉</Text>
          <Title order={1} fz="xl">
            Workout complete!
          </Title>
          {state.title && <Text c="dimmed">{state.title}</Text>}
          {typeof state.xpEarned === "number" && (
            <Text fz="xl" fw={800} c="yellow.7">
              +{state.xpEarned} XP
            </Text>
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
