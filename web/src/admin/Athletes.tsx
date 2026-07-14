import { useEffect, useState } from "react";
import { Badge, Button, Card, Group, NumberInput, Select, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { api, type Athlete } from "../api";

const COLORS = ["blue", "green", "red", "pink"];

/** Admin Athletes page (M1, Mantine restyle in M2): add + list. */
export default function AthletesPage() {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [name, setName] = useState("");
  const [birthYear, setBirthYear] = useState<number | string>("");
  const [avatarColor, setAvatarColor] = useState<string>("blue");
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
                <Table.Th>Color</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {athletes.map((a) => (
                <Table.Tr key={a.id}>
                  <Table.Td fw={600}>{a.name}</Table.Td>
                  <Table.Td>{a.birthYear ?? "—"}</Table.Td>
                  <Table.Td>{a.avatarColor ? <Badge color={a.avatarColor}>{a.avatarColor}</Badge> : "—"}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>
    </Stack>
  );
}
