import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Group,
  Modal,
  MultiSelect,
  NumberInput,
  Select,
  Stack,
  Table,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type Exercise, type ExercisePayload, type Metric, type ScoringType, type Sport } from "../api";

const SCORING_TYPES: ScoringType[] = ["measurement", "reps", "count", "boolean", "scale"];
const MEASUREMENT_UNITS = ["seconds", "feet", "meters", "mph", "lb", "days"];

interface FormState {
  slug: string;
  sport: string | null;
  name: string;
  description: string;
  instructions: string;
  scoringType: ScoringType;
  xpValue: number;
  tags: string[];
  metricKeys: string[];
  // scoring config fields (superset across types)
  unit: string;
  direction: string;
  targetValue: number | string;
  targetAttempts: number | string;
  countLabel: string;
  passLabel: string;
  failLabel: string;
  scaleMin: number | string;
  scaleMax: number | string;
}

const emptyForm: FormState = {
  slug: "",
  sport: null,
  name: "",
  description: "",
  instructions: "",
  scoringType: "reps",
  xpValue: 10,
  tags: [],
  metricKeys: [],
  unit: "seconds",
  direction: "higher_is_better",
  targetValue: "",
  targetAttempts: 10,
  countLabel: "",
  passLabel: "",
  failLabel: "",
  scaleMin: 1,
  scaleMax: 5,
};

function configFromForm(f: FormState): Record<string, unknown> {
  switch (f.scoringType) {
    case "measurement":
      return {
        unit: f.unit,
        direction: f.direction,
        ...(f.targetValue !== "" ? { targetValue: Number(f.targetValue) } : {}),
      };
    case "reps":
      return { unit: "reps", ...(f.targetValue !== "" ? { targetValue: Number(f.targetValue) } : {}) };
    case "count":
      return {
        targetAttempts: Number(f.targetAttempts || 1),
        ...(f.countLabel ? { label: f.countLabel } : {}),
      };
    case "boolean":
      return { ...(f.passLabel ? { passLabel: f.passLabel } : {}), ...(f.failLabel ? { failLabel: f.failLabel } : {}) };
    case "scale":
      return { min: Number(f.scaleMin), max: Number(f.scaleMax) };
  }
}

function formFromExercise(e: Exercise): FormState {
  const c = e.scoringConfig as Record<string, unknown>;
  return {
    ...emptyForm,
    slug: e.slug,
    sport: e.sport,
    name: e.name,
    description: e.description,
    instructions: e.instructions,
    scoringType: e.scoringType,
    xpValue: e.xpValue,
    tags: e.tags,
    metricKeys: e.metricKeys,
    unit: (c.unit as string) ?? "seconds",
    direction: (c.direction as string) ?? "higher_is_better",
    targetValue: (c.targetValue as number | undefined) ?? "",
    targetAttempts: (c.targetAttempts as number | undefined) ?? 10,
    countLabel: (c.label as string) ?? "",
    passLabel: (c.passLabel as string) ?? "",
    failLabel: (c.failLabel as string) ?? "",
    scaleMin: (c.min as number | undefined) ?? 1,
    scaleMax: (c.max as number | undefined) ?? 5,
  };
}

export default function ExercisesPage() {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [sports, setSports] = useState<Sport[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [filterSport, setFilterSport] = useState<string | null>(null);
  const [editing, setEditing] = useState<Exercise | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    api.getExercises(filterSport ?? undefined).then(setExercises).catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, [filterSport]);
  useEffect(() => {
    api.getSports().then(setSports).catch(() => setSports([]));
  }, []);

  // metric options for the form's sport
  useEffect(() => {
    if (form.sport) {
      api.getMetrics(form.sport).then(setMetrics).catch(() => setMetrics([]));
    } else {
      setMetrics([]);
    }
  }, [form.sport]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, sport: filterSport });
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (e: Exercise) => {
    setEditing(e);
    setForm(formFromExercise(e));
    setError(null);
    setModalOpen(true);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload: ExercisePayload = {
      slug: form.slug.trim(),
      sport: form.sport ?? undefined,
      name: form.name.trim(),
      description: form.description.trim(),
      instructions: form.instructions.trim(),
      scoringType: form.scoringType,
      scoringConfig: configFromForm(form),
      xpValue: Number(form.xpValue),
      tags: form.tags,
      metricKeys: form.metricKeys,
    };
    const action = editing
      ? api.updateExercise(editing.id, payload)
      : api.createExercise(payload);
    action
      .then(() => {
        setModalOpen(false);
        refresh();
      })
      .catch((err: Error) => setError(err.message));
  };

  const sportOptions = useMemo(() => sports.map((s) => ({ value: s.id, label: s.name })), [sports]);

  return (
    <Stack gap="md">
      <Card padding="lg" radius="lg" withBorder>
        <Group justify="space-between" mb="sm">
          <Title order={2} fz="md">
            Exercise library
          </Title>
          <Group gap="sm">
            <Select
              placeholder="All sports"
              clearable
              data={sportOptions}
              value={filterSport}
              onChange={setFilterSport}
              w={160}
            />
            <Button onClick={openCreate}>Add exercise</Button>
          </Group>
        </Group>
        {error && !modalOpen && (
          <Text c="red" fz="sm" mb="xs">
            {error}
          </Text>
        )}
        {exercises.length === 0 ? (
          <Text c="dimmed">No exercises yet — they come from content packs or the button above.</Text>
        ) : (
          <Table.ScrollContainer minWidth={640}>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Name</Table.Th>
                  <Table.Th>Sport</Table.Th>
                  <Table.Th>Scoring</Table.Th>
                  <Table.Th>XP</Table.Th>
                  <Table.Th>Tags</Table.Th>
                  <Table.Th>Metrics</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {exercises.map((e) => (
                  <Table.Tr key={e.id}>
                    <Table.Td fw={600}>{e.name}</Table.Td>
                    <Table.Td>{e.sport ?? <Text span c="dimmed">generic</Text>}</Table.Td>
                    <Table.Td>
                      <Badge variant="light">{e.scoringType}</Badge>
                    </Table.Td>
                    <Table.Td>{e.xpValue}</Table.Td>
                    <Table.Td>
                      <Group gap={4}>
                        {e.tags.map((t) => (
                          <Badge key={t} size="sm" variant="outline">
                            {t}
                          </Badge>
                        ))}
                      </Group>
                    </Table.Td>
                    <Table.Td fz="xs" c="dimmed">
                      {e.metricKeys.join(", ")}
                    </Table.Td>
                    <Table.Td>
                      <Button size="compact-xs" variant="subtle" onClick={() => openEdit(e)}>
                        Edit
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Card>

      <Modal opened={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit: ${editing.name}` : "Add exercise"} size="lg">
        <form onSubmit={submit}>
          <Stack gap="sm">
            <Group grow>
              <TextInput
                label="Slug"
                required
                disabled={!!editing}
                value={form.slug}
                onChange={(e) => set("slug", e.currentTarget.value)}
                placeholder="wall-scoops"
              />
              <Select
                label="Sport"
                placeholder="Generic (all sports)"
                clearable
                disabled={!!editing}
                data={sportOptions}
                value={form.sport}
                onChange={(v) => set("sport", v)}
              />
            </Group>
            <TextInput label="Name" required value={form.name} onChange={(e) => set("name", e.currentTarget.value)} />
            <Textarea
              label="Description"
              required
              autosize
              minRows={2}
              value={form.description}
              onChange={(e) => set("description", e.currentTarget.value)}
            />
            <Textarea
              label="Instructions"
              required
              autosize
              minRows={3}
              value={form.instructions}
              onChange={(e) => set("instructions", e.currentTarget.value)}
            />
            <Group grow>
              <Select
                label="Scoring type"
                data={SCORING_TYPES}
                value={form.scoringType}
                onChange={(v) => set("scoringType", (v as ScoringType) ?? "reps")}
              />
              <NumberInput label="XP value" min={0} value={form.xpValue} onChange={(v) => set("xpValue", Number(v) || 0)} />
            </Group>

            {form.scoringType === "measurement" && (
              <Group grow>
                <Select label="Unit" data={MEASUREMENT_UNITS} value={form.unit} onChange={(v) => set("unit", v ?? "seconds")} />
                <Select
                  label="Direction"
                  data={[
                    { value: "higher_is_better", label: "Higher is better" },
                    { value: "lower_is_better", label: "Lower is better" },
                  ]}
                  value={form.direction}
                  onChange={(v) => set("direction", v ?? "higher_is_better")}
                />
                <NumberInput label="Target (optional)" value={form.targetValue} onChange={(v) => set("targetValue", v)} />
              </Group>
            )}
            {form.scoringType === "reps" && (
              <NumberInput label="Target reps (optional)" min={1} value={form.targetValue} onChange={(v) => set("targetValue", v)} />
            )}
            {form.scoringType === "count" && (
              <Group grow>
                <NumberInput label="Target attempts" min={1} required value={form.targetAttempts} onChange={(v) => set("targetAttempts", v)} />
                <TextInput label="Label (optional)" value={form.countLabel} onChange={(e) => set("countLabel", e.currentTarget.value)} placeholder="Strikes thrown" />
              </Group>
            )}
            {form.scoringType === "boolean" && (
              <Group grow>
                <TextInput label="Pass label" value={form.passLabel} onChange={(e) => set("passLabel", e.currentTarget.value)} placeholder="Done" />
                <TextInput label="Fail label" value={form.failLabel} onChange={(e) => set("failLabel", e.currentTarget.value)} placeholder="Skipped it" />
              </Group>
            )}
            {form.scoringType === "scale" && (
              <Group grow>
                <NumberInput label="Min" value={form.scaleMin} onChange={(v) => set("scaleMin", v)} />
                <NumberInput label="Max" value={form.scaleMax} onChange={(v) => set("scaleMax", v)} />
              </Group>
            )}

            <TagsInput
              label="Tags"
              description='e.g. "pitching" — drives on_<tag>_days check-ins'
              value={form.tags}
              onChange={(v) => set("tags", v)}
            />
            <MultiSelect
              label="Linked metrics"
              description={form.sport ? undefined : "Pick a sport to link metrics"}
              disabled={!form.sport}
              data={metrics.map((m) => ({ value: m.key, label: m.label }))}
              value={form.metricKeys}
              onChange={(v) => set("metricKeys", v)}
            />

            {error && (
              <Text c="red" fz="sm">
                {error}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? "Save changes" : "Create"}</Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
