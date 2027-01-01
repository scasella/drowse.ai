import { expect, type Page } from "@playwright/test";
import { test } from "./origin-outage-fixture";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { composer, downloadButton, openFixtureWorkbench, openLayoutWorkbench, selectRoom, settle } from "./workbench-navigation";

async function fits(page: Page, width: number) {
  await page.setViewportSize({ width, height: 780 });
  await settle(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function download(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  // Chromium uses text/plain for the extensionless internal download path.
  const path = test.info().outputPath(file.suggestedFilename());
  await file.saveAs(path);
  return path;
}

test("recorded Compare is interactive without a model, a network connection or WebGPU", async ({ page, context }) => {
  const remote: string[] = [], errors: string[] = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("request", req => {
    if (["fetch", "xhr", "websocket", "worker"].includes(req.resourceType())) remote.push(req.url());
  });
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
  await page.goto("/compare/");
  await expect(page.getByText(/Recorded on WebGPU/)).toBeVisible();
  await context.setOffline(true);
  const trace = page.getByRole("region", { name: "Token probabilities" });
  await expect(trace).toHaveCount(0);
  await expect(page.getByText("Written instruction", { exact: true })).toHaveCount(0);
  const buttons = page.getByRole("button", { name: /^Choose [ABC]$/ });
  await expect(buttons).toHaveCount(3);
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const tops = await buttons.evaluateAll(els => els.map(el => el.getBoundingClientRect().top));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
  }
  await fits(page, 320);
  await buttons.first().click();
  await expect(page.getByText(/Your blind pick/)).toContainText("Answer A");
  await expect(trace).toBeVisible();
  const step = page.getByRole("button", { name: /^Steered token 4,/ });
  await step.click();
  await expect(trace).toContainText("token 4 of");
  await step.press("ArrowRight");
  await expect(trace).toContainText("token 5 of");
  await page.getByRole("button", { name: "Largest effect" }).click();
  await expect(page.getByRole("region", { name: "Layer effects" })).toContainText("steering removed");
  await fits(page, 320);
  await page.getByText("Token trace", { exact: true }).click();
  await expect(page).toHaveURL(/#replies$/);
  await expect(page.getByRole("link", { name: "Try on my GPU" })).toHaveAttribute("href", /app\?choose=1&model=gemma3-270m-instruct-f16&compare=humor$/);
  await page.getByText("Find strength", { exact: true }).click();
  await expect(page.getByText("Passed the held-out check")).toBeVisible();
  await fits(page, 320);
  await expect(page.getByRole("link", { name: "Try on my GPU" })).toHaveAttribute("href", /&compare=calibrate$/);
  const spec = JSON.parse(await readFile(await download(page, "Save setup"), "utf8"));
  expect(spec.cases).toHaveLength(10);
  expect(spec).not.toHaveProperty("holdout");
  await page.getByText("Blind review", { exact: true }).click();
  await expect(buttons).toHaveCount(3);
  expect(remote).toEqual([]);
  expect(errors).toEqual([]);
});

test("local reports open without uploads or executing a prompt", async ({ page, context, outageOrigin, browserName }) => {
  const traffic: string[] = [];
  const recorded = JSON.parse(await readFile("src/report/gemma3-270m.json", "utf8"));
  await page.goto(outageOrigin.url + "/compare/");
  await page.getByRole("button", { name: "Open report" }).waitFor();
  // Disconnect the serving origin for both engines. WebKit’s simulated
  // offline mode would fail even a new File(["{}"], "local.json").text().
  await outageOrigin.disconnect();
  if (browserName === "chromium") await context.setOffline(true);
  page.on("request", request => traffic.push(request.url()));
  const upload = page.locator('input[type="file"]');
  const open = (body: object) => upload.setInputFiles({ name: "report.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(body)) });
  await open(recorded.comparison.spec);
  await expect(page.getByRole("alert")).toContainText("A setup alone has no results");
  await expect(page.getByRole("button", { name: "Choose B" })).toBeVisible();
  const literal = "A private prompt </script><img src='/not-an-asset'>";
  recorded.comparison.spec.prompt = literal;
  recorded.comparison.model.model_id = "my-model";
  await open(recorded.comparison);
  await expect(page.getByRole("heading", { name: literal })).toBeVisible();
  await expect(page.getByText("Local report · my-model")).toBeVisible();
  await expect(page.getByRole("region", { name: "Token probabilities" })).toBeVisible();
  await expect(page.locator("img")).toHaveCount(0);
  await expect(page).toHaveURL(/\/compare\/$/);
  await fits(page, 320);
  await page.getByText("Blind review", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Choose A" })).toBeVisible();
  await open(recorded.calibration);
  await expect(page.getByText("Passed the held-out check")).toBeVisible();
  await page.getByRole("button", { name: "Back to example" }).click();
  await expect(page.getByText(/Recorded on WebGPU/)).toBeVisible();
  expect(traffic).toEqual([]);
});

test("Compare keeps its own draft across setup imports, room switches and history", async ({ page, browserName }) => {
  if (browserName === "webkit") await openLayoutWorkbench(page);
  else await openFixtureWorkbench(page);
  await composer(page).fill("Leave this in my chat");
  await selectRoom(page, "Compare");
  await page.getByRole("button", { name: "Draft", exact: true }).click();
  const prompt = page.getByLabel("Prompt", { exact: true });
  await expect(prompt).toHaveValue("Leave this in my chat");
  await prompt.fill("Only in Compare");
  await selectRoom(page, "Workbench");
  await expect(composer(page)).toHaveValue("Leave this in my chat");
  await selectRoom(page, "Compare");
  await expect(prompt).toHaveValue("Only in Compare");
  const upload = page.locator('.compare input[type="file"]');
  const open = (body: object) => upload.setInputFiles({ name: "setup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(body)) });
  await open({ prompt: "No instruction and no steering" });
  await expect(page.locator(".compare").getByRole("alert")).toContainText("Check");
  await expect(prompt).toHaveValue("Only in Compare");
  await open({ prompt: "From file", instruction: "Answer briefly." });
  await expect(prompt).toHaveValue("From file");
  await fits(page, 375);
  await fits(page, 1280);
  await page.getByRole("button", { name: "Find strength", exact: true }).click();
  await expect(page).toHaveURL(/#\/compare\/calibrate$/);
  await expect(page.getByRole("button", { name: "Run calibration" })).toBeVisible();
  await page.goBack();
  await expect(prompt).toHaveValue("From file");
  await selectRoom(page, "Workbench");
  await expect(composer(page)).toHaveValue("Leave this in my chat");
});

// Optional release smoke. The ordinary suite never downloads weights. On a
// WebGPU machine, DROWSE_TEST_WEBGPU=1 uses the catalog and a fresh browser
// profile, including the normal verified download and worker RPC transport.
if (process.env.DROWSE_TEST_WEBGPU === "1") test.use({ launchOptions: { chromiumSandbox: true, args: process.platform === "darwin" ? ["--use-angle=metal"] : [] } });

test.describe("WebGPU release", () => {
  test.skip(process.env.DROWSE_TEST_WEBGPU !== "1", "requires hardware WebGPU and a Gemma download");
  test("from the recorded example to local generation, export, reload and calibration", async ({ page, context }, info) => {
    test.setTimeout(420_000);
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.goto(process.env.DROWSE_TEST_PAGES === "1" ? "https://scasella.github.io/drowse.ai/compare/" : "/compare/");
    await page.getByRole("link", { name: "Try on my GPU" }).click();
    await expect(page.getByRole("heading", { name: "Gemma 3 270M" })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText("Compare three replies to one prompt.")).toBeVisible();
    const lighter = page.getByRole("button", { name: /^Skip extra / });
    if (await lighter.isVisible()) {
      await lighter.click();
      await expect(page.getByRole("button", { name: /^Include extra / })).toBeVisible();
    }
    await downloadButton(page).click();
    await expect(page.getByText("Compare", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 240_000 });
    const run = page.getByRole("button", { name: "Compare replies", exact: true });
    await expect(run).toBeEnabled({ timeout: 30_000 });
    await expect(page).toHaveURL(/#\/compare\/replies$/);
    await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(/cat might push/);
    await expect(page.getByText("One prompt, three replies")).toBeVisible();
    await expect(page.locator(".arrival")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("ready.png") });
    await run.click();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByText(/Stopped\. No partial results/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save JSON" })).toHaveCount(0);
    await run.click();
    await expect(page.getByRole("region", { name: "Layer effects" })).toBeVisible({ timeout: 90_000 });
    await page.screenshot({ path: info.outputPath("result.png"), fullPage: true });
    const report = await download(page, "Save JSON");
    const data = JSON.parse(await readFile(report, "utf8"));
    expect(data.model.backend).toBe("webgpu");
    expect(data.conditions).toEqual(["base", "steered", "prompted"]);
    expect(data.effects).toHaveLength(3);
    expect(data.replies[1].tokens[0].observed.logprobs).toHaveLength(3);
    await context.setOffline(true);
    const blind = await download(page, "Save blind review");
    const html = await download(page, "Save HTML");
    const standalone = await context.newPage();
    await standalone.goto(pathToFileURL(blind).href);
    await expect(standalone.getByText("Written instruction", { exact: true })).toHaveCount(0);
    await expect(standalone.getByRole("button", { name: "Choose B" })).toBeVisible();
    await standalone.getByRole("button", { name: "Choose B" }).click();
    await expect(standalone.getByRole("region", { name: "Layer effects" })).toBeVisible();
    await standalone.goto(pathToFileURL(html).href);
    await expect(standalone.getByRole("region", { name: "Token probabilities" })).toBeVisible();
    await standalone.close();
    await page.getByLabel("Prompt", { exact: true }).fill("A different prompt");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open setup" }).click();
    await (await chooser).setFiles(report);
    await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue(data.spec.prompt);
    await expect(page.getByText(/Setup loaded/)).toBeVisible();
    await expect(page.locator(".compare h2")).toBeFocused();
    await fits(page, 375);
    await page.screenshot({ path: info.outputPath("mobile.png"), fullPage: true });
    await fits(page, 1280);
    await page.getByRole("button", { name: "Find strength", exact: true }).click();
    await expect(page).toHaveURL(/#\/compare\/calibrate$/);
    await page.getByRole("button", { name: "Run calibration" }).click();
    await expect(page.getByRole("button", { name: "Save HTML", exact: true })).toBeVisible({ timeout: 120_000 });
    const calibration = JSON.parse(await readFile(await download(page, "Save JSON"), "utf8"));
    expect(calibration.candidates).toHaveLength(16);
    expect(calibration.holdout === null).toBe(calibration.selected === null);
    await fits(page, 375);
    await page.screenshot({ path: info.outputPath("calibration.png"), fullPage: true });
    expect(errors).toEqual([]);
  });
});
