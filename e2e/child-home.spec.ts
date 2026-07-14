import { expect, test } from "@playwright/test";

// M1 smoke test: the child home loads without error against a fresh (empty) DB.
test("child home loads and shows the no-athletes empty state", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "RISE" })).toBeVisible();
  await expect(page.getByText("No athletes set up yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Admin" })).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
