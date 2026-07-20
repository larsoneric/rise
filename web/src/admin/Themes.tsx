import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  ColorInput,
  ColorSwatch,
  Group,
  Modal,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { api, type ColorTheme, type SportTheme } from "../api";

/** Admin Themes: list/edit sport + color themes — reads/writes /data/themes (no DB). */
export default function ThemesPage() {
  const [colorThemes, setColorThemes] = useState<ColorTheme[]>([]);
  const [sportThemes, setSportThemes] = useState<SportTheme[]>([]);
  const [editingColor, setEditingColor] = useState<ColorTheme | null>(null);
  const [editingSport, setEditingSport] = useState<SportTheme | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    api.getColorThemes().then(setColorThemes).catch((e: Error) => setError(e.message));
    api.getSportThemes().then(setSportThemes).catch((e: Error) => setError(e.message));
  };
  useEffect(refresh, []);

  return (
    <Stack gap="md">
      {error && <Text c="red">{error}</Text>}

      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb={4}>
          Color themes
        </Title>
        <Text fz="xs" c="dimmed" mb="sm">
          One base color per hue — the app generates the full palette from it. Athletes pick theirs on the Athletes
          page.
        </Text>
        <Table>
          <Table.Tbody>
            {colorThemes.map((t) => (
              <Table.Tr key={t.id}>
                <Table.Td w={40}>
                  <ColorSwatch color={t.baseColor} size={24} />
                </Table.Td>
                <Table.Td fw={600}>{t.displayName}</Table.Td>
                <Table.Td ff="monospace" fz="sm">
                  {t.baseColor}
                </Table.Td>
                <Table.Td>
                  <Button size="compact-xs" variant="subtle" onClick={() => setEditingColor(t)}>
                    Edit
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>

      <Card padding="lg" radius="lg" withBorder>
        <Title order={2} fz="md" mb={4}>
          Sport themes
        </Title>
        <Text fz="xs" c="dimmed" mb="sm">
          Terminology here rewrites what the child app calls things ("workout" → "Training Session").
        </Text>
        <Table>
          <Table.Tbody>
            {sportThemes.map((t) => (
              <Table.Tr key={t.id}>
                <Table.Td fw={600}>{t.displayName}</Table.Td>
                <Table.Td>
                  <Group gap={4}>
                    {Object.entries(t.terminology).map(([k, v]) => (
                      <Badge key={k} size="sm" variant="light">
                        {k} → {v}
                      </Badge>
                    ))}
                  </Group>
                </Table.Td>
                <Table.Td>
                  <Button size="compact-xs" variant="subtle" onClick={() => setEditingSport(t)}>
                    Edit
                  </Button>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>

      {editingColor && (
        <ColorThemeModal
          theme={editingColor}
          onClose={(saved) => {
            setEditingColor(null);
            if (saved) refresh();
          }}
        />
      )}
      {editingSport && (
        <SportThemeModal
          theme={editingSport}
          onClose={(saved) => {
            setEditingSport(null);
            if (saved) refresh();
          }}
        />
      )}
    </Stack>
  );
}

function ColorThemeModal({ theme, onClose }: { theme: ColorTheme; onClose: (saved: boolean) => void }) {
  const [displayName, setDisplayName] = useState(theme.displayName);
  const [baseColor, setBaseColor] = useState(theme.baseColor);
  const [accentColor, setAccentColor] = useState(theme.accentColor ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    api
      .saveTheme("color", {
        id: theme.id,
        displayName: displayName.trim(),
        baseColor,
        ...(accentColor ? { accentColor } : {}),
      })
      .then(() => onClose(true))
      .catch((e: Error) => setError(e.message));
  };

  return (
    <Modal opened onClose={() => onClose(false)} title={`Edit color theme: ${theme.id}`}>
      <Stack gap="sm">
        <TextInput label="Display name" value={displayName} onChange={(e) => setDisplayName(e.currentTarget.value)} />
        <ColorInput label="Base color" value={baseColor} onChange={setBaseColor} format="hex" />
        <ColorInput label="Accent color (optional)" value={accentColor} onChange={setAccentColor} format="hex" />
        {error && (
          <Text c="red" fz="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function SportThemeModal({ theme, onClose }: { theme: SportTheme; onClose: (saved: boolean) => void }) {
  const [displayName, setDisplayName] = useState(theme.displayName);
  const [rows, setRows] = useState<[string, string][]>(Object.entries(theme.terminology));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const terminology = Object.fromEntries(rows.filter(([k, v]) => k.trim() && v.trim()));
    api
      .saveTheme("sport", {
        id: theme.id,
        displayName: displayName.trim(),
        terminology,
        iconSetKey: theme.iconSetKey,
      })
      .then(() => onClose(true))
      .catch((e: Error) => setError(e.message));
  };

  return (
    <Modal opened onClose={() => onClose(false)} title={`Edit sport theme: ${theme.id}`}>
      <Stack gap="sm">
        <TextInput label="Display name" value={displayName} onChange={(e) => setDisplayName(e.currentTarget.value)} />
        <Text fz="sm" fw={600}>
          Terminology
        </Text>
        {rows.map(([k, v], i) => (
          <Group key={i} gap="xs" wrap="nowrap">
            <TextInput
              value={k}
              onChange={(e) => setRows((r) => r.map((row, j) => (j === i ? [e.currentTarget.value, row[1]] : row)))}
              w={130}
            />
            <Text c="dimmed">→</Text>
            <TextInput
              value={v}
              style={{ flex: 1 }}
              onChange={(e) => setRows((r) => r.map((row, j) => (j === i ? [row[0], e.currentTarget.value] : row)))}
            />
          </Group>
        ))}
        <Button variant="subtle" size="compact-sm" onClick={() => setRows((r) => [...r, ["", ""]])}>
          + Add term
        </Button>
        {error && (
          <Text c="red" fz="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
