import { expect, test } from "@playwright/test";
import { activeSport as cfg } from "./fixtures/sports";

// Smoke: the child home loads without console errors against the seeded E2E DB.
test(`child home loads and shows the athlete picker [${cfg.sport}]`, async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "RISE" })).toBeVisible();
  await expect(page.getByText("Who's training today?")).toBeVisible();
  await expect(page.getByText("Desktop Kid")).toBeVisible();
  await expect(page.getByText("Mobile Kid")).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
