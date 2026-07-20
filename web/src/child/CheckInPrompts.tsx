import { useState } from "react";
import { Badge, Button, Card, Group, NumberInput, Slider, Stack, Text, Title } from "@mantine/core";
import { api, type CheckInSubmitResponse, type DueCheckIn } from "../api";

/**
 * Due check-in prompts, rendered ABOVE today's workout cards: gated check-ins
 * must be answered before that program's workout can start, and a tripped gate
 * turns into a visible "today's training was skipped — [reason]" state rather
 * than a silent disappearance.
 */
export default function CheckInPrompts({
  athleteId,
  checkIns,
  onAnswered,
}: {
  athleteId: string;
  checkIns: DueCheckIn[];
  onAnswered: (checkIn: DueCheckIn, result: CheckInSubmitResponse) => void;
}) {
  if (checkIns.length === 0) return null;
  return (
    <Stack gap="sm">
      <Title order={2} fz="lg">
        Check in first
      </Title>
      {checkIns.map((c) => (
        <CheckInCard key={`${c.scope}:${c.scopeId}:${c.key}`} athleteId={athleteId} checkIn={c} onAnswered={onAnswered} />
      ))}
    </Stack>
  );
}

function CheckInCard({
  athleteId,
  checkIn: c,
  onAnswered,
}: {
  athleteId: string;
  checkIn: DueCheckIn;
  onAnswered: (checkIn: DueCheckIn, result: CheckInSubmitResponse) => void;
}) {
  const min = (c.scoringConfig.min as number) ?? 1;
  const max = (c.scoringConfig.max as number) ?? 5;
  const labels = c.scoringConfig.labels as string[] | undefined;
  const [rating, setRating] = useState<number>(min);
  const [measurement, setMeasurement] = useState<number | string>("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = (value: Record<string, unknown>) => {
    setSubmitting(true);
    setError(null);
    api
      .submitCheckIn(athleteId, { checkInKey: c.key, scope: c.scope, scopeId: c.scopeId, value })
      .then((result) => onAnswered(c, result)) // gate outcome surfaces in the parent, which outlives this card
      .catch((e: Error) => {
        setError(e.message);
        setSubmitting(false);
      });
  };

  return (
    <Card padding="md" radius="lg" withBorder>
      <Group justify="space-between" align="flex-start" mb={6}>
        <Text fw={600}>{c.label}</Text>
        {c.hasGate && (
          <Badge size="sm" variant="light" color="orange">
            before training
          </Badge>
        )}
      </Group>
      {c.programName && (
        <Text fz="xs" c="dimmed" mb="xs">
          {c.programName}
        </Text>
      )}

      {c.scoringType === "scale" && (
        <Stack gap="xs">
          <Text fz="sm">
            {rating}
            {labels?.[rating - min] ? ` — ${labels[rating - min]}` : ""}
          </Text>
          <Slider
            min={min}
            max={max}
            step={1}
            value={rating}
            onChange={setRating}
            marks={Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, label: String(min + i) }))}
            mb="md"
          />
          <Button onClick={() => submit({ rating })} loading={submitting}>
            Answer
          </Button>
        </Stack>
      )}

      {c.scoringType === "boolean" && (
        <Group grow>
          <Button variant="light" color="teal" loading={submitting} onClick={() => submit({ passed: true })}>
            {(c.scoringConfig.passLabel as string) ?? "Yes"}
          </Button>
          <Button variant="light" color="orange" loading={submitting} onClick={() => submit({ passed: false })}>
            {(c.scoringConfig.failLabel as string) ?? "No"}
          </Button>
        </Group>
      )}

      {c.scoringType === "measurement" && (
        <Group align="flex-end">
          <NumberInput
            label={`Value (${(c.scoringConfig.unit as string) ?? ""})`}
            value={measurement}
            onChange={setMeasurement}
            style={{ flex: 1 }}
          />
          <Button
            disabled={typeof measurement !== "number"}
            loading={submitting}
            onClick={() => submit({ value: measurement })}
          >
            Answer
          </Button>
        </Group>
      )}

      {error && (
        <Text c="red" fz="sm" mt="xs">
          {error}
        </Text>
      )}
    </Card>
  );
}
