import { Link, useLocation } from "react-router-dom";
import { Box, Container, Group, Paper, Text, Title, UnstyledButton } from "@mantine/core";
import ModeToggle from "../theme/ModeToggle";

const NAV = [
  { to: "/", icon: "🏠", label: "Home" },
  { to: "/progress", icon: "📈", label: "Progress" },
  { to: "/metrics", icon: "📊", label: "Metrics" },
  { to: "/achievements", icon: "🏆", label: "Badges" },
  { to: "/history", icon: "📜", label: "History" },
];

/** Child layout: header with mode toggle + sticky bottom tab bar (mobile-first). */
export default function ChildShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  return (
    <Box pb={84}>
      <Container size="xs" py="md">
        <Group justify="space-between" mb="md">
          <Title order={1} fz="xl" c="brand" fw={900} style={{ letterSpacing: "-0.02em" }}>
            RISE
          </Title>
          <ModeToggle />
        </Group>
        {children}
      </Container>

      <Paper
        component="nav"
        withBorder
        radius={0}
        style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 100 }}
      >
        <Group justify="space-around" py={6} px="xs" wrap="nowrap">
          {NAV.map((item) => {
            const active = location.pathname === item.to;
            return (
              <UnstyledButton
                key={item.to}
                component={Link}
                to={item.to}
                aria-label={item.label}
                style={{ textAlign: "center", opacity: active ? 1 : 0.55, minWidth: 56 }}
              >
                <Text fz={22} lh={1.1}>
                  {item.icon}
                </Text>
                <Text fz={11} fw={active ? 700 : 500} c={active ? "brand" : "dimmed"}>
                  {item.label}
                </Text>
              </UnstyledButton>
            );
          })}
        </Group>
      </Paper>
    </Box>
  );
}
