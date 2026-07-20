import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CheckIcon,
  ColorSwatch,
  Divider,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type Athlete, type ColorTheme, type SubscriptionRow } from "../api";

const COLORS = ["blue", "green", "red", "pink"];

/** Admin Athletes: add/list + per-athlete Manage modal (hue pick, metric subscriptions). */
export default function AthletesPage() {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [name, setName] = useState("");
  const [birthYear, setBirthYear] = useState<number | string>("");
  const [avatarColor, setAvatarColor] = useState<string>("blue");
  const [managing, setManaging] = useState<Athlete | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    api.getAthletes().then(setAthletes).catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    api
      .createAthlete({
        name: name.trim(),
        birthYear: typeof birthYear === "number" ? birthYear : undefined,
        avatarColor,
      })
      .then(() => {
        setName("");
        setBirthYear("");
        refresh();
      })
      .catch((e: Error) => setError(e.message));
  };

  return (
    <Stack gap="md">
      <Card component="form" onSubmit={submit} padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb="sm">
          Add athlete
        </Title>
        <Group align="flex-end" gap="sm" wrap="wrap">
          <TextInput label="Name" required value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <NumberInput label="Birth year" min={1900} max={2100} w={110} value={birthYear} onChange={setBirthYear} />
          <Select label="Color" data={COLORS} value={avatarColor} onChange={(v) => setAvatarColor(v ?? "blue")} w={110} />
          <Button type="submit">Add</Button>
        </Group>
        {error && (
          <Text c="red" fz="sm" mt="xs">
            {error}
          </Text>
        )}
      </Card>

      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb="sm">
          Athletes
        </Title>
        {athletes.length === 0 ? (
          <Text c="dimmed">No athletes yet — add the first one above.</Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Birth year</Table.Th>
                <Table.Th>Theme</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {athletes.map((a) => {
                const prefs = a.preferences ? (JSON.parse(a.preferences) as Record<string, unknown>) : {};
                return (
                  <Table.Tr key={a.id}>
                    <Table.Td fw={600}>{a.name}</Table.Td>
                    <Table.Td>{a.birthYear ?? "—"}</Table.Td>
                    <Table.Td>
                      <Badge color={(prefs.colorThemeId as string) ?? "gray"} variant="light">
                        {(prefs.colorThemeId as string) ?? "default"}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Button size="compact-xs" variant="subtle" onClick={() => setManaging(a)}>
                        Manage
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      {managing && <ManageModal athlete={managing} onClose={() => { setManaging(null); refresh(); }} />}
    </Stack>
  );
}

function ManageModal({ athlete, onClose }: { athlete: Athlete; onClose: () => void }) {
  const [themes, setThemes] = useState<ColorTheme[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [hue, setHue] = useState<string | null>(() => {
    const prefs = athlete.preferences ? (JSON.parse(athlete.preferences) as Record<string, unknown>) : {};
    return (prefs.colorThemeId as string) ?? null;
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getColorThemes().then(setThemes).catch(() => setThemes([]));
    api.getSubscriptions(athlete.id).then(setSubscriptions).catch((e: Error) => setError(e.message));
  }, [athlete.id]);

  const pickHue = (id: string) => {
    setHue(id);
    api.updateAthlete(athlete.id, { preferences: { colorThemeId: id } }).catch((e: Error) => setError(e.message));
  };

  const toggle = (row: SubscriptionRow, subscribed: boolean) => {
    setSubscriptions((cur) => cur.map((r) => (r.metricId === row.metricId ? { ...r, subscribed } : r)));
    api.toggleSubscription(athlete.id, row.metricId, subscribed).catch((e: Error) => {
      setError(e.message);
      setSubscriptions((cur) => cur.map((r) => (r.metricId === row.metricId ? { ...r, subscribed: !subscribed } : r)));
    });
  };

  const bySport = new Map<string, SubscriptionRow[]>();
  for (const row of subscriptions) {
    bySport.set(row.sportId, [...(bySport.get(row.sportId) ?? []), row]);
  }

  return (
    <Modal opened onClose={onClose} title={`Manage: ${athlete.name}`}>
      <Stack gap="md">
        <div>
          <Text fw={600} fz="sm" mb={6}>
            Favorite color (their app theme)
          </Text>
          <Group gap="sm">
            {themes.map((t) => (
              <ColorSwatch
                key={t.id}
                component="button"
                type="button"
                color={t.baseColor}
                size={36}
                style={{ cursor: "pointer" }}
                onClick={() => pickHue(t.id)}
                aria-label={`Theme ${t.displayName}`}
              >
                {hue === t.id && <CheckIcon size={14} color="white" />}
              </ColorSwatch>
            ))}
          </Group>
        </div>

        <Divider />

        <div>
          <Text fw={600} fz="sm" mb={2}>
            Tracked metrics
          </Text>
          <Text fz="xs" c="dimmed" mb="xs">
            Only checked metrics show up on {athlete.name}'s Metrics page.
          </Text>
          {[...bySport.entries()].map(([sportId, rows]) => (
            <div key={sportId}>
              <Text fz="xs" c="dimmed" tt="uppercase" mt="xs" mb={4}>
                {sportId}
              </Text>
              <Stack gap={6}>
                {rows.map((row) => (
                  <Switch
                    key={row.metricId}
                    label={`${row.label} (${row.unit})`}
                    checked={row.subscribed}
                    onChange={(e) => toggle(row, e.currentTarget.checked)}
                  />
                ))}
              </Stack>
            </div>
          ))}
          {subscriptions.length === 0 && <Text c="dimmed" fz="sm">No metrics in the catalog yet.</Text>}
        </div>

        {error && (
          <Text c="red" fz="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
