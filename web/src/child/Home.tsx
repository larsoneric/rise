import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Center,
  Container,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { api, type Athlete } from "../api";
import TodaySection from "./TodaySection";

const AVATAR_COLOR: Record<string, string> = {
  blue: "blue",
  green: "green",
  red: "red",
  pink: "pink",
};

/**
 * Child shell (M1, restyled with Mantine in M2): athlete picker with empty-state
 * handling. The picked athlete is remembered device-locally; the real Home
 * dashboard replaces the placeholder in M5.
 */
export default function ChildHome() {
  const [athletes, setAthletes] = useState<Athlete[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem("rise.athleteId"));

  useEffect(() => {
    api
      .getAthletes()
      .then(setAthletes)
      .catch((e: Error) => setError(e.message));
  }, []);

  const select = (id: string) => {
    localStorage.setItem("rise.athleteId", id);
    setSelectedId(id);
  };

  const selected = athletes?.find((a) => a.id === selectedId);

  return (
    <Container size="xs" py="xl">
      <Stack gap="lg">
        <Title order={1} ta="center" c="brand" fw={900} style={{ letterSpacing: "-0.02em" }}>
          RISE
        </Title>

        {error && <Alert color="red">Something went wrong loading athletes: {error}</Alert>}

        {!error && athletes === null && (
          <Center py="xl">
            <Loader />
          </Center>
        )}

        {!error && athletes !== null && athletes.length === 0 && (
          <Card padding="xl" radius="lg" withBorder ta="center">
            <Text fz={40}>🏟️</Text>
            <Title order={2} fz="xl" mb="xs">
              No athletes set up yet
            </Title>
            <Text c="dimmed" mb="md">
              Ask a parent to add you in Admin.
            </Text>
            <Button component={Link} to="/admin/athletes">
              Open Admin
            </Button>
          </Card>
        )}

        {!error && athletes !== null && athletes.length > 0 && (
          <>
            <Title order={2} fz="lg" fw={500}>
              Who's training today?
            </Title>
            <SimpleGrid cols={{ base: 2, sm: 3 }}>
              {athletes.map((a) => (
                <UnstyledButton key={a.id} onClick={() => select(a.id)}>
                  <Card
                    padding="lg"
                    radius="lg"
                    withBorder
                    ta="center"
                    style={
                      a.id === selectedId
                        ? { borderColor: "var(--mantine-color-brand-filled)", borderWidth: 3 }
                        : undefined
                    }
                  >
                    <Center mb="sm">
                      <Avatar size="lg" radius="xl" color={AVATAR_COLOR[a.avatarColor ?? ""] ?? "gray"} variant="filled">
                        {a.name.charAt(0).toUpperCase()}
                      </Avatar>
                    </Center>
                    <Text fw={600}>{a.name}</Text>
                  </Card>
                </UnstyledButton>
              ))}
            </SimpleGrid>
            {selected && (
              <>
                <Card padding="md" radius="lg" withBorder ta="center">
                  <Text fw={600} fz="lg">
                    Hi, {selected.name}! 👋
                  </Text>
                </Card>
                <TodaySection athleteId={selected.id} />
              </>
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}
