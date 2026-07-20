import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  Container,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { api, type HistoryEntry } from "../api";
import { StatusBadge } from "./TodaySection";
import { useRiseTheme } from "../theme/ThemeProvider";
import ChildShell from "./ChildShell";

/**
 * Child History (M3): past workouts with excused/rescheduled/edited/skipped states
 * clearly labeled, plus the kid-initiated "mark as excused" and "move to tomorrow"
 * actions. `skipped` renders with its triggering check-in even though nothing sets
 * it until M4's gate logic.
 */
export default function HistoryPage() {
  const { athleteId } = useRiseTheme();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [excusing, setExcusing] = useState<HistoryEntry | null>(null);
  const [reason, setReason] = useState("");

  const refresh = () => {
    if (!athleteId) return;
    api
      .getHistory(athleteId)
      .then((h) => setEntries(h.entries))
      .catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, [athleteId]);

  if (!athleteId) {
    return (
      <Container size="xs" py="xl" ta="center">
        <Text c="dimmed">Pick your profile first.</Text>
        <Button component={Link} to="/" variant="subtle">
          Go home
        </Button>
      </Container>
    );
  }

  const submitExcuse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!excusing) return;
    api
      .excuseWorkout(excusing.id, reason.trim())
      .then(() => {
        setExcusing(null);
        setReason("");
        refresh();
      })
      .catch((err: Error) => setError(err.message));
  };

  const moveToTomorrow = (entry: HistoryEntry) => {
    setError(null);
    api.rescheduleWorkout(entry.id).then(refresh).catch((err: Error) => setError(err.message));
  };

  return (
    <ChildShell>
      <Stack gap="md">
        <Title order={1} fz="xl">
          History
        </Title>
        {error && <Text c="red">{error}</Text>}

        {entries === null ? (
          <Loader mx="auto" />
        ) : entries.length === 0 ? (
          <Card padding="xl" radius="lg" withBorder ta="center">
            <Text c="dimmed">Nothing here yet — your training story starts with your first workout!</Text>
          </Card>
        ) : (
          entries.map((entry) => (
            <Card key={entry.id} padding="md" radius="lg" withBorder>
              <Group justify="space-between" align="flex-start">
                <div>
                  <Text fw={600}>
                    {entry.scheduledDate} · {entry.program.name}
                  </Text>
                  <Text c="dimmed" fz="sm">
                    week {entry.weekNumber} · {entry.dayKey}
                  </Text>
                  <Group gap="xs" mt={6}>
                    {entry.rescheduledFromDate && (
                      <Badge size="sm" variant="outline" color="gray">
                        moved from {entry.rescheduledFromDate}
                      </Badge>
                    )}
                    {entry.editCount > 0 && (
                      <Badge size="sm" variant="outline" color="grape">
                        edited ×{entry.editCount}
                      </Badge>
                    )}
                    {entry.result && (
                      <Badge size="sm" variant="light" color="yellow">
                        +{entry.result.xpEarned} XP
                      </Badge>
                    )}
                  </Group>
                  {entry.status === "excused" && entry.excuseReason && (
                    <Text fz="sm" c="yellow.8" mt={4}>
                      Excused: {entry.excuseReason}
                    </Text>
                  )}
                  {entry.status === "skipped" && (
                    <Text fz="sm" c="orange" mt={4}>
                      Skipped by check-in ({(entry.skipCheckInKey ?? "check-in").replaceAll("_", " ")}) — safety first.
                    </Text>
                  )}
                  {entry.editCount > 0 && entry.result?.editedAt && (
                    <Text fz="sm" c="grape" mt={4}>
                      Result corrected {entry.editCount}× — last on {new Date(entry.result.editedAt).toLocaleDateString()}.
                    </Text>
                  )}
                </div>
                <StatusBadge status={entry.status} />
              </Group>

              {(entry.canExcuse || entry.canMoveToTomorrow) && (
                <Group mt="sm" gap="xs">
                  {entry.canExcuse && (
                    <Button size="compact-sm" variant="default" onClick={() => setExcusing(entry)}>
                      Mark as excused
                    </Button>
                  )}
                  {entry.canMoveToTomorrow && (
                    <Button size="compact-sm" variant="default" onClick={() => moveToTomorrow(entry)}>
                      Move to tomorrow
                    </Button>
                  )}
                </Group>
              )}
            </Card>
          ))
        )}
      </Stack>

      <Modal
        opened={excusing !== null}
        onClose={() => setExcusing(null)}
        title={`Excuse ${excusing?.scheduledDate ?? ""}?`}
      >
        <form onSubmit={submitExcuse}>
          <Stack gap="sm">
            <Text fz="sm" c="dimmed">
              That's okay — life happens. Just say why, so it stays honest.
            </Text>
            <Textarea
              placeholder="e.g. family trip, felt sick…"
              required
              autosize
              minRows={2}
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setExcusing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={reason.trim().length === 0}>
                Excuse it
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </ChildShell>
  );
}
