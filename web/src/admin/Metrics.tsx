import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type Metric, type Sport } from "../api";

interface FormState {
  key: string;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  description: string;
}

const emptyForm: FormState = { key: "", label: "", unit: "", higherIsBetter: true, description: "" };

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
    setForm({ key: m.key, label: m.label, unit: m.unit, higherIsBetter: m.higherIsBetter, description: m.description ?? "" });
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
          higherIsBetter: form.higherIsBetter,
          description: form.description.trim() || null,
        })
      : api.createMetric(sportId, {
          key: form.key.trim(),
          label: form.label.trim(),
          unit: form.unit.trim(),
          higherIsBetter: form.higherIsBetter,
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
                    <Badge variant="light" color={m.higherIsBetter ? "teal" : "orange"}>
                      {m.higherIsBetter ? "higher is better" : "lower is better"}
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
            <Switch
              label="Higher is better"
              description="Off for times — a sprint PR is the lowest value"
              checked={form.higherIsBetter}
              onChange={(e) => set("higherIsBetter", e.currentTarget.checked)}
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
