/**
 * The full child flow, SPORT-AGNOSTIC: every sport-specific string comes from
 * fixtures/sports.ts (selected by E2E_SPORT, default baseball). The same file
 * must pass for every sport with zero code changes — that's the M7 acceptance
 * criterion. Flow: picker → gated check-in blocks its workout → complete a day
 * with all five scoring types → XP/badge → excuse a miss → retroactive
 * reschedule → gate fails visibly → history labels every state.
 */
import { expect, test, type Page } from "@playwright/test";
import { activeSport as cfg } from "./fixtures/sports";

const card = (page: Page, text: string | RegExp) => page.locator(".mantine-Card-root").filter({ hasText: text });

test(`full child flow [${cfg.sport}]`, async ({ page }, testInfo) => {
  const kid = testInfo.project.name === "mobile-chrome" ? "Mobile Kid" : "Desktop Kid";

  await test.step("athlete picker", async () => {
    await page.goto("/");
    await page.getByText(kid, { exact: true }).click();
    await expect(page.getByText(`Hi, ${kid}!`)).toBeVisible();
    await expect(page.getByText("Level 1")).toBeVisible();
  });

  await test.step("one card per due workout; the gated one is blocked until its check-in", async () => {
    await expect(card(page, cfg.allTypesDay).first()).toBeVisible();
    const gatedCard = card(page, cfg.gatedDay).first();
    await expect(gatedCard).toBeVisible();
    await expect(gatedCard.getByRole("link", { name: "Start" })).toHaveAttribute("data-disabled", "true");
    await expect(gatedCard.getByText(/Answer your check-in first/)).toBeVisible();
    // gate prompt renders ABOVE the workout, before any exercises are shown
    await expect(page.getByText(cfg.gateLabel)).toBeVisible();
  });

  await test.step("answer the sport-level check-in (no gate — nothing blocks)", async () => {
    const sportCheckIn = card(page, cfg.sportCheckInLabel);
    await sportCheckIn.getByRole("slider").focus();
    await page.keyboard.press("ArrowRight"); // any rating is fine
    await sportCheckIn.getByRole("button", { name: "Answer" }).click();
    await expect(page.getByText(cfg.sportCheckInLabel)).toBeHidden();
  });

  await test.step("complete the all-five-types workout", async () => {
    await card(page, cfg.allTypesDay)
      .filter({ hasText: "pending" })
      .getByRole("link", { name: "Start" })
      .click();

    await page.getByLabel(cfg.measurementLabel).fill("8.5"); // measurement
    // reps: stepper prefilled with target — leave
    await page.getByLabel(cfg.countLabel).fill("7"); // count: X of Y
    // boolean: segmented control defaults to the pass label — leave
    await page.getByRole("slider").last().focus(); // scale
    await page.keyboard.press("End");

    await page.getByRole("button", { name: /Finish/ }).click();
    await expect(page.getByText(`${cfg.workoutTerm} complete!`)).toBeVisible(); // sport terminology
    await expect(page.getByText(`+${cfg.dayXp} XP`)).toBeVisible();
    await expect(page.getByText("ROOKIE", { exact: false })).toBeVisible(); // first-workout badge
    await page.getByRole("link", { name: "Back home" }).click();
  });

  await test.step("XP updated; completed card shows done", async () => {
    await expect(page.getByTestId("stats-card").getByText(`${cfg.dayXp} XP`, { exact: true })).toBeVisible();
    await expect(card(page, cfg.allTypesDay).getByText(new RegExp(`Done! \\+${cfg.dayXp} XP`))).toBeVisible();
  });

  await test.step("excuse yesterday's missed workout from history", async () => {
    await page.getByRole("link", { name: "History", exact: true }).click();
    const missedGated = card(page, cfg.gatedProgram).filter({ hasText: "missed" });
    await missedGated.getByRole("button", { name: "Mark as excused" }).click();
    await page.getByPlaceholder(/family trip/).fill("felt sick");
    await page.getByRole("button", { name: "Excuse it" }).click();
    await expect(page.getByText("Excused: felt sick")).toBeVisible();
  });

  await test.step("retroactively reschedule yesterday's other miss to today", async () => {
    const missedAllTypes = card(page, cfg.allTypesProgram).filter({ hasText: "missed" });
    await missedAllTypes.getByRole("button", { name: "Move to tomorrow" }).click();
    await expect(page.getByText(/moved from/).first()).toBeVisible();
  });

  await test.step("streak survives the excused day; complete the moved workout", async () => {
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByText(/🔥 1 day/)).toBeVisible(); // excused preserved it
    const moved = card(page, cfg.allTypesDay).filter({ hasText: "pending" });
    await expect(moved.getByText(/moved from/)).toBeVisible();

    await moved.getByRole("link", { name: "Start" }).click();
    await page.getByLabel(cfg.measurementLabel).fill("8.4");
    await page.getByLabel(cfg.countLabel).fill("8");
    await page.getByRole("button", { name: /Finish/ }).click();
    await expect(page.getByText(`${cfg.workoutTerm} complete!`)).toBeVisible();
    await page.getByRole("link", { name: "Back home" }).click();
  });

  await test.step("failing the gated check-in skips the workout VISIBLY", async () => {
    const gatePrompt = card(page, cfg.gateLabel);
    await gatePrompt.getByRole("slider").focus();
    await page.keyboard.press("End"); // max -> trips the >= 4 gate
    await expect(gatePrompt.getByText("5", { exact: true }).first()).toBeVisible();
    await gatePrompt.getByRole("button", { name: "Answer" }).click();

    await expect(page.getByText("Today's training was skipped")).toBeVisible();
    await expect(card(page, cfg.gatedDay).getByText(/Skipped today for a good reason/)).toBeVisible();
    await expect(card(page, cfg.gatedDay).getByText("skipped", { exact: true })).toBeVisible();
  });

  await test.step("history labels every state distinctly", async () => {
    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(page.getByText(cfg.gateSkipText)).toBeVisible(); // skipped + which check-in
    await expect(page.getByText("Excused: felt sick")).toBeVisible(); // excused + reason
    await expect(page.getByText(/moved from/).first()).toBeVisible(); // rescheduled + original date
    await expect(page.getByText(`+${cfg.dayXp} XP`).first()).toBeVisible(); // completed + XP
  });
});
