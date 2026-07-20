import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  Container,
  Divider,
  Group,
  Loader,
  NumberInput,
  SegmentedControl,
  Slider,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type DueCheckIn, type ResolvedExercise, type SubmittedResult, type WorkoutDetail } from "../api";
import { useRiseTheme } from "../theme/ThemeProvider";

type ValueState = Record<string, Record<string, unknown>>;
type NotesState = Record<string, string>;

/** The workout runner: one input widget per exercise, chosen by scoringType (§4). */
export default function TodayWorkoutPage() {
  const { instanceId } = useParams<{ instanceId: string }>();
  const { athleteId } = useRiseTheme();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<WorkoutDetail | null>(null);
  const [gatedCheckIns, setGatedCheckIns] = useState<DueCheckIn[]>([]);
  const [values, setValues] = useState<ValueState>({});
  const [notes, setNotes] = useState<NotesState>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!instanceId) return;
    // Gate guard for deep links: if this assignment still has an unanswered gated
    // check-in, the exercises stay hidden — the gate decides first, always.
    if (athleteId) {
      api
        .getDueCheckIns(athleteId)
        .then((due) => setGatedCheckIns(due.filter((c) => c.hasGate && c.scope === "program")))
        .catch(() => setGatedCheckIns([]));
    }
    api
      .getWorkoutInstance(instanceId)
      .then((d) => {
        setDetail(d);
        // sensible starting values per type so the kid adjusts rather than types from scratch
        const initial: ValueState = {};
        for (const e of d.exercises) {
          switch (e.scoringType) {
            case "reps":
              initial[e.exerciseSlug] = { reps: (e.scoringConfig.targetValue as number) ?? e.reps ?? 0 };
              break;
            case "count":
              initial[e.exerciseSlug] = { successCount: 0, attempts: (e.scoringConfig.targetAttempts as number) ?? 10 };
              break;
            case "boolean":
              initial[e.exerciseSlug] = { passed: true };
              break;
            case "scale": {
              const min = (e.scoringConfig.min as number) ?? 1;
              const max = (e.scoringConfig.max as number) ?? 5;
              initial[e.exerciseSlug] = { rating: Math.round((min + max) / 2) };
              break;
            }
            default:
              initial[e.exerciseSlug] = {};
          }
        }
        setValues(initial);
      })
      .catch((e: Error) => setError(e.message));
  }, [instanceId]);

  const blocks = useMemo(() => {
    if (!detail) return [];
    const grouped = new Map<string, ResolvedExercise[]>();
    for (const e of detail.exercises) {
      grouped.set(e.blockLabel, [...(grouped.get(e.blockLabel) ?? []), e]);
    }
    return [...grouped.entries()];
  }, [detail]);

  if (error && !detail) {
    return (
      <Container size="xs" py="xl">
        <Text c="red">{error}</Text>
      </Container>
    );
  }
  if (!detail) {
    return (
      <Container size="xs" py="xl" ta="center">
        <Loader />
      </Container>
    );
  }

  const setValue = (slug: string, v: Record<string, unknown>) =>
    setValues((cur) => ({ ...cur, [slug]: { ...cur[slug], ...v } }));

  const submit = () => {
    setSubmitting(true);
    setError(null);
    const exerciseResults: SubmittedResult[] = detail.exercises.map((e) => ({
      exerciseSlug: e.exerciseSlug,
      value: values[e.exerciseSlug] ?? {},
      ...(notes[e.exerciseSlug]?.trim() ? { notes: notes[e.exerciseSlug].trim() } : {}),
    }));
    api
      .completeWorkout(detail.id, exerciseResults)
      .then((r) =>
        navigate(`/workout/${detail.id}/complete`, {
          state: { ...r, title: detail.title },
        }),
      )
      .catch((e: Error) => {
        setError(e.message);
        setSubmitting(false);
      });
  };

  const alreadyDone = detail.status === "completed";
  const blockingGate = gatedCheckIns.find((c) => c.scopeId === detail.assignmentId);
  if (blockingGate && !alreadyDone) {
    return (
      <Container size="xs" py="lg">
        <Stack gap="md">
          <Title order={1} fz="xl">
            {detail.title}
          </Title>
          <Card padding="xl" radius="lg" withBorder ta="center">
            <Text fz={40}>🩺</Text>
            <Text fw={600} mb={4}>
              Check in before you train
            </Text>
            <Text c="dimmed" mb="md">
              "{blockingGate.label}" decides whether today's a go — answer it on the home screen first.
            </Text>
            <Button component="a" href="/">
              Go to check-in
            </Button>
          </Card>
        </Stack>
      </Container>
    );
  }

  return (
    <Container size="xs" py="lg">
      <Stack gap="md">
        <div>
          <Title order={1} fz="xl">
            {detail.title}
          </Title>
          <Group gap="xs" mt={4}>
            <Badge variant="light">{detail.program.name}</Badge>
            <Badge variant="light" color="yellow">
              {detail.xpValue} XP
            </Badge>
            {detail.estimatedMinutes && <Badge variant="light">~{detail.estimatedMinutes} min</Badge>}
          </Group>
        </div>

        {alreadyDone ? (
          <Card padding="lg" radius="lg" withBorder ta="center">
            <Text fw={600} c="teal">
              This workout is already completed. 🎉
            </Text>
            <Button component="a" href="/" variant="subtle" mt="sm">
              Back home
            </Button>
          </Card>
        ) : (
          <>
            {blocks.map(([label, exercises]) => (
              <div key={label}>
                <Divider label={label} labelPosition="left" mb="sm" />
                <Stack gap="sm">
                  {exercises.map((e) => (
                    <ExerciseCard
                      key={e.exerciseSlug}
                      exercise={e}
                      value={values[e.exerciseSlug] ?? {}}
                      onChange={(v) => setValue(e.exerciseSlug, v)}
                      notes={notes[e.exerciseSlug] ?? ""}
                      onNotes={(n) => setNotes((cur) => ({ ...cur, [e.exerciseSlug]: n }))}
                    />
                  ))}
                </Stack>
              </div>
            ))}

            {error && <Text c="red">{error}</Text>}
            <Button size="lg" fullWidth onClick={submit} loading={submitting}>
              Finish workout — earn {detail.xpValue} XP
            </Button>
          </>
        )}
      </Stack>
    </Container>
  );
}

function ExerciseCard({
  exercise: e,
  value,
  onChange,
  notes,
  onNotes,
}: {
  exercise: ResolvedExercise;
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
  notes: string;
  onNotes: (n: string) => void;
}) {
  return (
    <Card padding="md" radius="lg" withBorder>
      <Group justify="space-between" align="flex-start" mb={4}>
        <Text fw={600}>{e.name}</Text>
        <Badge size="sm" variant="light" color="yellow">
          {e.xpValue} XP
        </Badge>
      </Group>
      {(e.sets || e.reps) && (
        <Text fz="sm" c="dimmed" mb={4}>
          {e.sets ? `${e.sets} sets` : ""}
          {e.sets && e.reps ? " × " : ""}
          {e.reps ? `${e.reps} reps` : ""}
        </Text>
      )}
      <Text fz="sm" c="dimmed" mb="sm">
        {e.instructions}
      </Text>

      <ScoringInput exercise={e} value={value} onChange={onChange} />

      <TextInput
        mt="sm"
        size="xs"
        placeholder="Notes (optional)"
        value={notes}
        onChange={(ev) => onNotes(ev.currentTarget.value)}
      />
    </Card>
  );
}

/** The §4 mapping: measurement -> numeric field, reps -> stepper, count -> X of Y, boolean -> toggle, scale -> slider. */
function ScoringInput({
  exercise: e,
  value,
  onChange,
}: {
  exercise: ResolvedExercise;
  value: Record<string, unknown>;
  onChange: (v: Record<string, unknown>) => void;
}) {
  switch (e.scoringType) {
    case "measurement": {
      const unit = (e.scoringConfig.unit as string) ?? "";
      const target = e.scoringConfig.targetValue as number | undefined;
      return (
        <NumberInput
          label={`Result (${unit})${target !== undefined ? ` — target ${target}` : ""}`}
          value={(value.value as number) ?? ""}
          onChange={(v) => onChange({ value: typeof v === "number" ? v : undefined })}
          decimalScale={2}
          min={0}
        />
      );
    }
    case "reps": {
      const target = e.scoringConfig.targetValue as number | undefined;
      return (
        <NumberInput
          label={`Reps done${target !== undefined ? ` — target ${target}` : ""}`}
          value={(value.reps as number) ?? 0}
          onChange={(v) => onChange({ reps: typeof v === "number" ? v : 0 })}
          min={0}
          allowDecimal={false}
        />
      );
    }
    case "count": {
      const label = (e.scoringConfig.label as string) ?? "Successes";
      return (
        <Group grow>
          <NumberInput
            label={label}
            value={(value.successCount as number) ?? 0}
            onChange={(v) => onChange({ successCount: typeof v === "number" ? v : 0 })}
            min={0}
            allowDecimal={false}
          />
          <NumberInput
            label="Attempts"
            value={(value.attempts as number) ?? 0}
            onChange={(v) => onChange({ attempts: typeof v === "number" ? v : 0 })}
            min={1}
            allowDecimal={false}
          />
        </Group>
      );
    }
    case "boolean": {
      const passLabel = (e.scoringConfig.passLabel as string) ?? "Done";
      const failLabel = (e.scoringConfig.failLabel as string) ?? "Not today";
      return (
        <SegmentedControl
          fullWidth
          data={[
            { value: "true", label: passLabel },
            { value: "false", label: failLabel },
          ]}
          value={String(value.passed ?? true)}
          onChange={(v) => onChange({ passed: v === "true" })}
        />
      );
    }
    case "scale": {
      const min = (e.scoringConfig.min as number) ?? 1;
      const max = (e.scoringConfig.max as number) ?? 5;
      const labels = e.scoringConfig.labels as string[] | undefined;
      const rating = (value.rating as number) ?? min;
      return (
        <div>
          <Text fz="sm" mb={4}>
            Rating: {rating}
            {labels?.[rating - min] ? ` — ${labels[rating - min]}` : ""}
          </Text>
          <Slider
            min={min}
            max={max}
            step={1}
            value={rating}
            onChange={(v) => onChange({ rating: v })}
            marks={Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, label: String(min + i) }))}
            mb="md"
          />
        </div>
      );
    }
  }
}
