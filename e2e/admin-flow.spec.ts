/**
 * Admin flow, SPORT-AGNOSTIC (fixture data from fixtures/sports.ts): login →
 * add athlete → the content-synced program is listed ("import" is the automatic
 * sync by design) → assign → toggle a metric subscription (persistence proven)
 * → dashboard today row → reports with transparency columns + the metric.
 */
import { expect, test, type Page } from "@playwright/test";
import { activeSport as cfg } from "./fixtures/sports";

const card = (page: Page, text: string | RegExp) => page.locator(".mantine-Card-root").filter({ hasText: text });

test(`admin flow [${cfg.sport}]`, async ({ page }, testInfo) => {
  const kid = testInfo.project.name === "mobile-chrome" ? "Report Kid M" : "Report Kid D";

  await test.step("login", async () => {
    await page.goto("/admin");
    await page.getByPlaceholder("Password").fill("password");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  });

  await test.step("add athlete", async () => {
    await page.getByRole("link", { name: "Athletes" }).click();
    await page.getByLabel("Name").fill(kid);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("cell", { name: kid })).toBeVisible();
  });

  await test.step("program arrived via content sync; assign it", async () => {
    await page.getByRole("link", { name: "Programs" }).click();
    const program = page.getByRole("button", { name: cfg.realProgram });
    await expect(program).toBeVisible();
    await program.click();
    await page.getByRole("button", { name: "Assign to athlete" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Athlete").click();
    await page.getByRole("option", { name: kid }).click();
    await dialog.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.getByText(new RegExp(`Assigned .* to ${kid} .* \\d+ workouts scheduled`))).toBeVisible();
  });

  await test.step("toggle a metric subscription and prove it persists", async () => {
    await page.getByRole("link", { name: "Athletes" }).click();
    await page
      .getByRole("row", { name: new RegExp(kid) })
      .getByRole("button", { name: "Manage" })
      .click();

    const dialog = page.getByRole("dialog");
    const metricSwitch = dialog.getByRole("switch", { name: cfg.metricSwitch });
    await expect(metricSwitch).not.toBeChecked();
    await metricSwitch.check();
    await expect(metricSwitch).toBeChecked();
    await dialog.getByRole("button", { name: "Done" }).click();

    await page
      .getByRole("row", { name: new RegExp(kid) })
      .getByRole("button", { name: "Manage" })
      .click();
    await expect(page.getByRole("dialog").getByRole("switch", { name: cfg.metricSwitch })).toBeChecked();
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  });

  await test.step("dashboard reflects the athlete's today status", async () => {
    await page.getByRole("link", { name: "Dashboard" }).click();
    const row = page.getByRole("row", { name: new RegExp(kid) });
    await expect(row).toBeVisible();
    await expect(row.getByText(cfg.dashboardChip).first()).toBeVisible(); // chip or rest-day, never blank
  });

  await test.step("reports show the assignment + transparency columns + subscribed metric", async () => {
    await page.getByRole("link", { name: "Reports", exact: true }).click();

    const completionCard = card(page, "Completion");
    const reportRow = completionCard.getByRole("row", { name: new RegExp(kid) });
    await expect(reportRow).toBeVisible();
    await expect(reportRow.getByText("0%")).toBeVisible();
    await expect(reportRow.getByText(/0\/\d+/)).toBeVisible();
    await expect(reportRow.getByTestId("excused-count")).toHaveText("0");

    const metricsCard = card(page, "Metrics summary");
    const metricRow = metricsCard.getByRole("row", { name: new RegExp(kid) });
    await expect(metricRow.getByText(cfg.metricLabel)).toBeVisible();
  });
});
