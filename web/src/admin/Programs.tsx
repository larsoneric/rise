import { useEffect, useState } from "react";
import {
  Accordion,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type Athlete, type ProgramSummary, type ProgramVersion } from "../api";

/**
 * Admin Programs page: list + versions + assign-to-athlete. No import/export UI
 * and no builder — programs are hand-authored JSON in the content-packs repo,
 * synced automatically on container restart (architecture.md resolved decisions).
 */
export default function ProgramsPage() {
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);
  const [versions, setVersions] = useState<Record<string, ProgramVersion[]>>({});
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [assigning, setAssigning] = useState<ProgramSummary | null>(null);
  const [athleteId, setAthleteId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getPrograms().then(setPrograms).catch((e: Error) => setError(e.message));
    api.getAthletes().then(setAthletes).catch(() => setAthletes([]));
  }, []);

  const loadVersions = (slug: string | null) => {
    if (!slug || versions[slug]) return;
    api
      .getProgramVersions(slug)
      .then((v) => setVersions((cur) => ({ ...cur, [slug]: v })))
      .catch((e: Error) => setError(e.message));
  };

  const openAssign = (p: ProgramSummary) => {
    setAssigning(p);
    setAthleteId(athletes[0]?.id ?? null);
    setError(null);
    setMessage(null);
  };

  const submitAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigning || !athleteId) return;
    setError(null);
    api
      .createAssignment({ athleteId, programSlug: assigning.slug, startDate })
      .then((r) => {
        const kid = athletes.find((a) => a.id === athleteId)?.name ?? "athlete";
        setMessage(`Assigned "${assigning.name}" to ${kid} starting ${startDate} — ${r.workoutCount} workouts scheduled.`);
        setAssigning(null);
      })
      .catch((err: Error) => setError(err.message));
  };

  return (
    <Stack gap="md">
      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb="xs">
          Programs
        </Title>
        <Text c="dimmed" fz="sm" mb="md">
          Programs are authored as JSON in the content-packs repo and sync automatically when the server restarts —
          there's nothing to upload here.
        </Text>
        {message && (
          <Text c="teal" fz="sm" mb="xs">
            {message}
          </Text>
        )}
        {error && !assigning && (
          <Text c="red" fz="sm" mb="xs">
            {error}
          </Text>
        )}
        {programs.length === 0 ? (
          <Text c="dimmed">No programs imported yet.</Text>
        ) : (
          <Accordion onChange={loadVersions}>
            {programs.map((p) => (
              <Accordion.Item key={p.slug} value={p.slug}>
                <Accordion.Control>
                  <Group gap="sm">
                    <Text fw={600}>{p.name}</Text>
                    <Badge variant="light">{p.sportId}</Badge>
                    <Text c="dimmed" fz="sm">
                      v{p.latestVersion}
                      {p.versionCount > 1 ? ` (${p.versionCount} versions)` : ""}
                    </Text>
                  </Group>
                </Accordion.Control>
                <Accordion.Panel>
                  <Group justify="flex-end" mb="sm">
                    <Button size="xs" onClick={() => openAssign(p)} disabled={athletes.length === 0}>
                      Assign to athlete
                    </Button>
                  </Group>
                  {athletes.length === 0 && (
                    <Text c="dimmed" fz="xs" ta="right" mb="xs">
                      Add an athlete first to assign this program.
                    </Text>
                  )}
                  {!versions[p.slug] ? (
                    <Text c="dimmed" fz="sm">
                      Loading versions…
                    </Text>
                  ) : (
                    <Table>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Version</Table.Th>
                          <Table.Th>Name</Table.Th>
                          <Table.Th>Imported</Table.Th>
                          <Table.Th>Content hash</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {versions[p.slug].map((v) => (
                          <Table.Tr key={v.id}>
                            <Table.Td>
                              <Badge variant={v.version === p.latestVersion ? "filled" : "outline"}>v{v.version}</Badge>
                            </Table.Td>
                            <Table.Td>{v.name}</Table.Td>
                            <Table.Td>{new Date(v.importedAt).toLocaleString()}</Table.Td>
                            <Table.Td>
                              <Text span ff="monospace" fz="xs" c="dimmed">
                                {v.contentHash.slice(0, 12)}…
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ))}
                      </Table.Tbody>
                    </Table>
                  )}
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        )}
      </Card>

      <Modal opened={assigning !== null} onClose={() => setAssigning(null)} title={assigning ? `Assign: ${assigning.name}` : ""}>
        <form onSubmit={submitAssign}>
          <Stack gap="sm">
            <Select
              label="Athlete"
              required
              data={athletes.map((a) => ({ value: a.id, label: a.name }))}
              value={athleteId}
              onChange={setAthleteId}
            />
            <TextInput
              label="Start date"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.currentTarget.value)}
              description="Week 1 is the calendar week containing this date; days before it are skipped"
            />
            {error && (
              <Text c="red" fz="sm">
                {error}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setAssigning(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!athleteId}>
                Assign
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
