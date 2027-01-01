import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { devUrl, preferView, settle, sourceUrl } from "./workbench-navigation";

test("Simple can switch to calibration after resizing results", async ({ page, context, browserName }) => {
  const { comparison, calibration } = JSON.parse(await readFile("src/report/gemma3-270m.json", "utf8"));
  const errors: string[] = [];
  page.on("pageerror", err => errors.push(err.message));
  await preferView(page, "simple");
  await page.goto(devUrl + "/app?layoutFixture=1#/compare/replies");
  const run = page.getByRole("button", { name: "Compare replies", exact: true });
  await expect(run).toBeEnabled();
  // The layout fixture has no logits. Supply the recorded replies only for
  // this UI test. The opt-in release test exercises the real worker.
  await page.evaluate(async ({ url, comparison, calibration }) => {
    const { verify } = (await import(url)).getRuntimeClient();
    verify.compare = async () => comparison;
    verify.calibrate = async () => calibration;
  }, { url: sourceUrl("lib/runtime/registry.ts"), comparison, calibration });
  await run.click();
  await expect(page.getByRole("region", { name: "Layer effects" })).toBeVisible();
  // WebKit's emulated offline mode disables local File reads too. Block all HTTP instead.
  if (browserName === "webkit") await context.route(/^https?:/, route => route.abort("internetdisconnected"));
  else await context.setOffline(true);

  const open = (body: object) => page.locator('.compare input[type="file"]').setInputFiles({
    name: "report.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(body)),
  });
  await page.getByLabel("Prompt", { exact: true }).fill("A different prompt");
  await open(comparison);
  await expect(page.getByText(/Setup loaded/)).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    await settle(page);
  }
  await expect(page.locator(".compare h2")).toBeFocused();
  await page.getByRole("button", { name: "Find strength", exact: true }).click();
  await expect(page).toHaveURL(/#\/compare\/calibrate$/);
  await open(calibration);
  await page.getByRole("button", { name: "Run calibration" }).click();
  await expect(page.getByText("Passed the held-out check")).toBeVisible();
  expect(errors).toEqual([]);
});
