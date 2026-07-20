import { useEffect, useState } from "react";
import { Badge, Card, Group, Loader, Progress, Stack, Table, Text, Title, Tooltip } from "@mantine/core";
import { api, type CompletionReportRow, type MetricsSummaryRow } from "../api";

/**
 * Admin Reports: completion per athlete/program with the honor-system
 * transparency columns (excused, skipped, edited — each distinct), plus the
 * per-metric summary. Read-only by design.
 */
export default function ReportsPage() {
  const [completion, setCompletion] = useState<CompletionReportRow[] | null>(null);
  const [metrics, setMetrics] = useState<MetricsSummaryRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getCompletionReport(), api.getMetricsSummaryReport()])
      .then(([c, m]) => {
        setCompletion(c);
        setMetrics(m);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Text c="red">{error}</Text>;
  if (!completion) return <Loader mx="auto" />;

  return (
    <Stack gap="md">
      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb={4}>
          Completion
        </Title>
        <Text fz="xs" c="dimmed" mb="sm">
          Excused, skipped, and edited are shown separately on purpose — that's the transparency the honor system runs
          on.
        </Text>
        {completion.length === 0 ? (
          <Text c="dimmed">No athletes yet.</Text>
        ) : (
          <Table.ScrollContainer minWidth={720}>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Athlete</Table.Th>
                  <Table.Th>Program</Table.Th>
                  <Table.Th>Progress</Table.Th>
                  <Table.Th>Done</Table.Th>
                  <Table.Th>
                    <Tooltip label="Kid-excused misses (with reasons in their history)">
                      <span>Excused</span>
                    </Tooltip>
                  </Table.Th>
                  <Table.Th>
                    <Tooltip label="Auto-skipped by a safety check-in gate">
                      <span>Skipped</span>
                    </Tooltip>
                  </Table.Th>
                  <Table.Th>Missed</Table.Th>
                  <Table.Th>
                    <Tooltip label="Results the kid corrected after logging (edit count in parentheses)">
                      <span>Edited</span>
                    </Tooltip>
                  </Table.Th>
                  <Table.Th>Streak</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {completion.flatMap((row) =>
                  row.assignments.length === 0
                    ? [
                        <Table.Tr key={row.athlete.id}>
                          <Table.Td fw={600}>{row.athlete.name}</Table.Td>
                          <Table.Td colSpan={8}>
                            <Text c="dimmed" fz="sm">
                              No programs assigned.
                            </Text>
                          </Table.Td>
                        </Table.Tr>,
                      ]
                    : row.assignments.map((a, i) => (
                        <Table.Tr key={a.assignmentId}>
                          <Table.Td fw={600}>{i === 0 ? row.athlete.name : ""}</Table.Td>
                          <Table.Td>
                            <Text fz="sm">{a.program.name}</Text>
                            <Text fz="xs" c="dimmed">
                              v{a.program.version} · from {a.startDate}
                            </Text>
                          </Table.Td>
                          <Table.Td w={140}>
                            <Group gap={6} wrap="nowrap">
                              <Progress value={a.completionPercent} size="md" radius="xl" style={{ flex: 1 }} />
                              <Text fz="xs">{a.completionPercent}%</Text>
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            {a.counts.completed}/{a.counts.total}
                          </Table.Td>
                          <Table.Td>
                            <Badge variant="light" color="yellow" data-testid="excused-count">
                              {a.excusedDays}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Badge variant="light" color="orange">
                              {a.skippedDays}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Badge variant="light" color="gray">
                              {a.counts.missed}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Badge variant="light" color="grape">
                              {a.editedResults}
                              {a.totalEdits > a.editedResults ? ` (${a.totalEdits})` : ""}
                            </Badge>
                          </Table.Td>
                          <Table.Td>{i === 0 ? `🔥 ${row.streak}` : ""}</Table.Td>
                        </Table.Tr>
                      )),
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Card>

      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb="sm">
          Metrics summary
        </Title>
        {metrics.every((m) => m.metrics.length === 0) ? (
          <Text c="dimmed">No tracked metrics yet — turn some on per athlete on the Athletes page.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Athlete</Table.Th>
                <Table.Th>Metric</Table.Th>
                <Table.Th>Entries</Table.Th>
                <Table.Th>Latest</Table.Th>
                <Table.Th>Best</Table.Th>
                <Table.Th>Change</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {metrics.flatMap((row) =>
                row.metrics.map((m, i) => (
                  <Table.Tr key={`${row.athlete.id}:${m.key}`}>
                    <Table.Td fw={600}>{i === 0 ? row.athlete.name : ""}</Table.Td>
                    <Table.Td>
                      {m.label}{" "}
                      {m.direction === "neutral" && (
                        <Badge size="xs" variant="outline" color="gray">
                          tracked
                        </Badge>
                      )}
                    </Table.Td>
                    <Table.Td>{m.entryCount}</Table.Td>
                    <Table.Td>{m.latest ? `${m.latest.value} ${m.unit}` : "—"}</Table.Td>
                    <Table.Td>{m.best !== null ? `${m.best} ${m.unit}` : "—"}</Table.Td>
                    <Table.Td>
                      {m.change !== null ? (
                        <Text fz="sm" span>
                          {m.change > 0 ? "+" : ""}
                          {m.change} {m.unit}
                        </Text>
                      ) : (
                        "—"
                      )}
                    </Table.Td>
                  </Table.Tr>
                )),
              )}
            </Table.Tbody>
          </Table>
        )}
      </Card>
    </Stack>
  );
}
