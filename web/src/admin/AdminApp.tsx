import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { api, type AdminSession } from "../api";
import AthletesPage from "./Athletes";
import ExercisesPage from "./Exercises";
import MetricsPage from "./Metrics";
import ProgramsPage from "./Programs";
import DashboardPage from "./Dashboard";
import ReportsPage from "./Reports";
import ThemesPage from "./Themes";

const NAV = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/athletes", label: "Athletes" },
  { to: "/admin/exercises", label: "Exercises" },
  { to: "/admin/metrics", label: "Metrics" },
  { to: "/admin/programs", label: "Programs" },
  { to: "/admin/themes", label: "Themes" },
  { to: "/admin/reports", label: "Reports" },
];

/**
 * Admin shell: password prompt (client-side; mutations are enforced server-side
 * by the adminAuth plugin) + Athletes/Exercises/Metrics/Programs pages.
 */
export default function AdminApp() {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSession()
      .then(setSession)
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) {
    return (
      <Frame>
        <Alert color="red">Couldn't reach the server: {error}</Alert>
      </Frame>
    );
  }
  if (session === null) {
    return (
      <Frame>
        <Center py="xl">
          <Loader />
        </Center>
      </Frame>
    );
  }
  if (session.gateEnabled && !session.authenticated) {
    return <PasswordPrompt onSuccess={setSession} />;
  }

  return (
    <Frame
      nav={
        <Group gap="md">
          {NAV.map((item) => (
            <NavAnchor key={item.to} to={item.to} label={item.label} />
          ))}
          <Anchor component={Link} to="/" c="dimmed" fz="sm">
            Child view
          </Anchor>
          {session.gateEnabled && (
            <Button variant="subtle" color="gray" size="compact-sm" ml="auto" onClick={() => api.logout().then(setSession)}>
              Log out
            </Button>
          )}
        </Group>
      }
    >
      <Routes>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="athletes" element={<AthletesPage />} />
        <Route path="exercises" element={<ExercisesPage />} />
        <Route path="metrics" element={<MetricsPage />} />
        <Route path="programs" element={<ProgramsPage />} />
        <Route path="themes" element={<ThemesPage />} />
        <Route path="reports" element={<ReportsPage />} />
      </Routes>
    </Frame>
  );
}

function NavAnchor({ to, label }: { to: string; label: string }) {
  const location = useLocation();
  const active = location.pathname.startsWith(to);
  return (
    <Anchor component={Link} to={to} fw={active ? 700 : 500} underline={active ? "always" : "hover"} fz="sm">
      {label}
    </Anchor>
  );
}

function PasswordPrompt({ onSuccess }: { onSuccess: (s: AdminSession) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    api
      .login(password)
      .then(onSuccess)
      .catch((e: Error) => setError(e.message));
  };

  return (
    <Frame>
      <Center>
        <Card component="form" onSubmit={submit} padding="xl" radius="lg" withBorder w={320}>
          <Stack gap="sm">
            <Title order={2} fz="lg">
              Admin password
            </Title>
            <PasswordInput
              autoFocus
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
            />
            {error && (
              <Text c="red" fz="sm">
                {error}
              </Text>
            )}
            <Button type="submit" fullWidth>
              Unlock
            </Button>
          </Stack>
        </Card>
      </Center>
    </Frame>
  );
}

function Frame({ children, nav }: { children: React.ReactNode; nav?: React.ReactNode }) {
  return (
    <Container size="md" py="xl">
      <Stack gap="md">
        <div>
          <Title order={1} fz="xl" fw={900} c="brand" style={{ letterSpacing: "-0.02em" }}>
            RISE{" "}
            <Text span fz="sm" fw={500} c="dimmed">
              admin
            </Text>
          </Title>
          {nav && <div style={{ marginTop: 12 }}>{nav}</div>}
        </div>
        {children}
      </Stack>
    </Container>
  );
}
