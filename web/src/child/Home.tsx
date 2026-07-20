import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  api,
  type AchievementBadge,
  type Assignment,
  type Athlete,
  type AthleteStats,
  type DueCheckIn,
  type HistoryEntry,
  type TodayResponse,
} from "../api";
import { athletePreferences, useRiseTheme } from "../theme/ThemeProvider";
import ChildShell from "./ChildShell";
import CheckInPrompts from "./CheckInPrompts";
import TodaySection, { StatusBadge } from "./TodaySection";
import { ACHIEVEMENT_ICONS } from "./Achievements";

const AVATAR_COLOR: Record<string, string> = { blue: "blue", green: "green", red: "red", pink: "pink" };

/** The flagship child Home: picker -> full dashboard (stats, check-ins, today, badges, programs, timeline). */
export default function ChildHome() {
  const { athleteId } = useRiseTheme();
  return athleteId ? <Dashboard key={athleteId} athleteId={athleteId} /> : <AthletePicker />;
}

// ------------------------------------------------------------------ picker

function AthletePicker() {
  const { selectAthlete } = useRiseTheme();
  const [athletes, setAthletes] = useState<Athlete[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getAthletes().then(setAthletes).catch((e: Error) => setError(e.message));
  }, []);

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
                <UnstyledButton key={a.id} onClick={() => selectAthlete(a.id)}>
                  <Card padding="lg" radius="lg" withBorder ta="center">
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
          </>
        )}
      </Stack>
    </Container>
  );
}

// --------------------------------------------------------------- dashboard

function Dashboard({ athleteId }: { athleteId: string }) {
  const { athlete, selectAthlete, iconForSport } = useRiseTheme();
  const [stats, setStats] = useState<AthleteStats | null>(null);
  const [today, setToday] = useState<TodayResponse | null>(null);
  const [checkIns, setCheckIns] = useState<DueCheckIn[] | null>(null);
  const [achievements, setAchievements] = useState<AchievementBadge[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [timeline, setTimeline] = useState<HistoryEntry[]>([]);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    Promise.all([
      api.getStats(athleteId),
      api.getToday(athleteId),
      api.getDueCheckIns(athleteId),
      api.getAchievements(athleteId),
      api.getAssignments(athleteId),
      api.getHistory(athleteId),
    ])
      .then(([s, t, c, ach, asg, h]) => {
        setStats(s);
        setToday(t);
        setCheckIns(c);
        setAchievements(ach);
        setAssignments(asg);
        setTimeline(h.entries.filter((e) => e.status !== "pending").slice(0, 5));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [athleteId]);

  useEffect(refresh, [refresh]);

  if (error) {
    return (
      <ChildShell>
        <Alert color="red">Couldn't load your dashboard: {error}</Alert>
      </ChildShell>
    );
  }
  if (!stats || !today || !checkIns) {
    return (
      <ChildShell>
        <Center py="xl">
          <Loader />
        </Center>
      </ChildShell>
    );
  }

  // A workout is blocked while its assignment has an unanswered GATED check-in.
  const blockedAssignments = new Set(
    checkIns.filter((c) => c.hasGate && c.scope === "program").map((c) => c.scopeId),
  );

  const recentBadges = achievements
    .filter((a) => a.earned)
    .sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""))
    .slice(0, 3);

  const activeAssignments = assignments.filter((a) => a.status === "active");
  const hue = (athletePreferences(athlete).colorThemeId as string) ?? null;
  void hue;

  const level = stats.levelInfo;
  const span = level.nextLevelXp !== null ? level.nextLevelXp - level.levelFloor : null;
  const xpPercent = span ? Math.round((level.xpIntoLevel / span) * 100) : 100;

  return (
    <ChildShell>
      <Stack gap="lg">
        {/* greeting + switch */}
        <Group justify="space-between">
          <Group gap="sm">
            <Avatar
              size="md"
              radius="xl"
              variant="filled"
              color={AVATAR_COLOR[athlete?.avatarColor ?? ""] ?? "brand"}
            >
              {(athlete?.name ?? "?").charAt(0).toUpperCase()}
            </Avatar>
            <Title order={2} fz="xl">
              Hi, {athlete?.name ?? "athlete"}! 👋
            </Title>
          </Group>
          <Button variant="subtle" size="compact-sm" c="dimmed" onClick={() => selectAthlete(null)}>
            Switch
          </Button>
        </Group>

        {/* level / XP / streak */}
        <Card padding="lg" radius="lg" withBorder data-testid="stats-card">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <Badge size="lg" variant="filled">
                Level {level.level}
              </Badge>
              <Text fz="sm" c="dimmed">
                {level.totalXp} XP
              </Text>
            </Group>
            <Text fz="lg" fw={700}>
              🔥 {stats.streak} day{stats.streak === 1 ? "" : "s"}
            </Text>
          </Group>
          <Progress value={xpPercent} size="lg" radius="xl" aria-label="XP progress" />
          <Text fz="xs" c="dimmed" mt={4}>
            {level.xpToNextLevel !== null
              ? `${level.xpToNextLevel} XP to level ${level.level + 1}`
              : "Max level — legend status 🏆"}
          </Text>
        </Card>

        {/* due check-ins ABOVE today's cards: gates decide before exercises show */}
        <CheckInPrompts
          athleteId={athleteId}
          checkIns={checkIns}
          onAnswered={(checkIn, result) => {
            if (result.gate.failed) {
              setGateNotice(checkIn.key.replaceAll("_", " "));
            }
            refresh();
          }}
        />

        {gateNotice && (
          <Alert color="orange" title="Today's training was skipped" radius="lg" withCloseButton onClose={() => setGateNotice(null)}>
            Good call being honest — that's exactly what this check is for. Rest up today; your plan picks back up
            next session. (Skipped by: {gateNotice})
          </Alert>
        )}

        <TodaySection today={today} blockedAssignments={blockedAssignments} onChanged={refresh} />

        {/* recent achievements */}
        {recentBadges.length > 0 && (
          <div>
            <Group justify="space-between" mb="xs">
              <Title order={2} fz="lg">
                Latest badges
              </Title>
              <Button component={Link} to="/achievements" variant="subtle" size="compact-sm">
                All badges
              </Button>
            </Group>
            <Group gap="sm">
              {recentBadges.map((b) => (
                <Badge key={b.id} size="lg" variant="light" leftSection={ACHIEVEMENT_ICONS[b.iconKey] ?? "🏅"}>
                  {b.name}
                </Badge>
              ))}
            </Group>
          </div>
        )}

        {/* active programs */}
        {activeAssignments.length > 0 && (
          <div>
            <Group justify="space-between" mb="xs">
              <Title order={2} fz="lg">
                Your plans
              </Title>
              <Button component={Link} to="/progress" variant="subtle" size="compact-sm">
                Progress
              </Button>
            </Group>
            <Stack gap="xs">
              {activeAssignments.map((a) => {
                const done = a.counts.completed;
                const pct = a.counts.total > 0 ? Math.round((done / a.counts.total) * 100) : 0;
                return (
                  <Card key={a.id} padding="md" radius="lg" withBorder>
                    <Group justify="space-between" mb={6}>
                      <Text fw={600} fz="sm">
                        {iconForSport(a.program.sportId)} {a.program.name}
                      </Text>
                      <Text fz="xs" c="dimmed">
                        {done}/{a.counts.total}
                      </Text>
                    </Group>
                    <Progress value={pct} size="sm" radius="xl" />
                  </Card>
                );
              })}
            </Stack>
          </div>
        )}

        {/* activity timeline */}
        {timeline.length > 0 && (
          <div>
            <Group justify="space-between" mb="xs">
              <Title order={2} fz="lg">
                Recent activity
              </Title>
              <Button component={Link} to="/history" variant="subtle" size="compact-sm">
                Full history
              </Button>
            </Group>
            <Stack gap={6}>
              {timeline.map((e) => (
                <Group key={e.id} justify="space-between" wrap="nowrap">
                  <Text fz="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                    {e.scheduledDate.slice(5)}
                  </Text>
                  <Text fz="sm" style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {e.program.name}
                  </Text>
                  <StatusBadge status={e.status} />
                </Group>
              ))}
            </Stack>
          </div>
        )}
      </Stack>
    </ChildShell>
  );
}
