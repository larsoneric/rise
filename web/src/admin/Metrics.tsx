import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type Metric, type MetricDirection, type Sport } from "../api";

const DIRECTION_OPTIONS: { value: MetricDirection; label: string }[] = [
  { value: "higher_is_better", label: "Higher is better" },
  { value: "lower_is_better", label: "Lower is better" },
  { value: "neutral", label: "Neutral — just tracked" },
];

const DIRECTION_BADGE: Record<MetricDirection, { color: string; label: string }> = {
  higher_is_better: { color: "teal", label: "higher is better" },
  lower_is_better: { color: "orange", label: "lower is better" },
  neutral: { color: "gray", label: "tracked" },
};

interface FormState {
  key: string;
  label: string;
  unit: string;
  direction: MetricDirection;
  description: string;
}

const emptyForm: FormState = { key: "", label: "", unit: "", direction: "neutral", description: "" };

export default function MetricsPage() {
  const [sports, setSports] = useState<Sport[]>([]);
  const [sportId, setSportId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [editing, setEditing] = useState<Metric | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSports()
      .then((s) => {
        setSports(s);
        if (s.length > 0) setSportId((cur) => cur ?? s[0].id);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const refresh = () => {
    if (sportId) api.getMetrics(sportId).then(setMetrics).catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, [sportId]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (m: Metric) => {
    setEditing(m);
    setForm({ key: m.key, label: m.label, unit: m.unit, direction: m.direction, description: m.description ?? "" });
    setError(null);
    setModalOpen(true);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sportId) return;
    setError(null);
    const action = editing
      ? api.updateMetric(editing.id, {
          label: form.label.trim(),
          unit: form.unit.trim(),
          direction: form.direction,
          description: form.description.trim() || null,
        })
      : api.createMetric(sportId, {
          key: form.key.trim(),
          label: form.label.trim(),
          unit: form.unit.trim(),
          direction: form.direction,
          description: form.description.trim() || undefined,
        });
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
            Metric catalog
          </Title>
          <Group gap="sm">
            <Select data={sportOptions} value={sportId} onChange={setSportId} w={160} />
            <Button onClick={openCreate} disabled={!sportId}>
              Add metric
            </Button>
          </Group>
        </Group>
        {error && !modalOpen && (
          <Text c="red" fz="sm" mb="xs">
            {error}
          </Text>
        )}
        {metrics.length === 0 ? (
          <Text c="dimmed">No metrics for this sport yet.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Label</Table.Th>
                <Table.Th>Key</Table.Th>
                <Table.Th>Unit</Table.Th>
                <Table.Th>Direction</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {metrics.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td fw={600}>{m.label}</Table.Td>
                  <Table.Td>
                    <Text span ff="monospace" fz="sm">
                      {m.key}
                    </Text>
                  </Table.Td>
                  <Table.Td>{m.unit}</Table.Td>
                  <Table.Td>
                    <Badge variant="light" color={DIRECTION_BADGE[m.direction].color}>
                      {DIRECTION_BADGE[m.direction].label}
                    </Badge>
                  </Table.Td>
                  <Table.Td>
                    <Button size="compact-xs" variant="subtle" onClick={() => openEdit(m)}>
                      Edit
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      <Modal opened={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit: ${editing.label}` : "Add metric"}>
        <form onSubmit={submit}>
          <Stack gap="sm">
            <TextInput
              label="Key"
              required
              disabled={!!editing}
              placeholder="pitch_velocity"
              description="snake_case, immutable once created"
              value={form.key}
              onChange={(e) => set("key", e.currentTarget.value)}
            />
            <TextInput label="Label" required value={form.label} onChange={(e) => set("label", e.currentTarget.value)} />
            <TextInput label="Unit" required placeholder="mph" value={form.unit} onChange={(e) => set("unit", e.currentTarget.value)} />
            <Select
              label="Direction"
              description='"Neutral" for tracked-only metrics like height and weight — no better or worse'
              data={DIRECTION_OPTIONS}
              value={form.direction}
              onChange={(v) => set("direction", (v as MetricDirection) ?? "neutral")}
              allowDeselect={false}
            />
            <Textarea label="Description (optional)" autosize minRows={2} value={form.description} onChange={(e) => set("description", e.currentTarget.value)} />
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
