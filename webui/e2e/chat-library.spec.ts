import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { buffer as readStreamBuffer, text as readStreamText } from "node:stream/consumers";
import {
  arrived,
  chatsHeading, downloadButton, composer, devUrl, inspector, openFixtureWorkbench, openMenuItem, returnToChats,
  selectRoom, sendMessage, settle, sourceUrl, storesUrl, toolDialog, waitForReply,
} from "./workbench-navigation";
import { dashboardSource } from "../scripts/repository.mjs";

// Saved chats through the hosted shell and the 6.0 workbench: backups, import, Your chats,
// Download chat, and the model's settings (reset, version).

const servicesUrl = sourceUrl("lib/runtime/services.ts");
const themeUrl = sourceUrl("lib/theme.ts");

async function workbench(page: Page) {
  await page.goto(`${devUrl}/app?layoutFixture=instruments`);
  await expect(composer(page)).toBeVisible();
}

/** One action of a chat's own menu on the chats page. */
async function chatAction(page: Page, row: Locator, chat: string, action: string) {
  await row.getByRole("button", { name: `More for “${chat}”`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** The Inspector's Sampling section, opened if it is folded. */
async function temperature(page: Page) {
  const slider = inspector(page).getByRole("slider", { name: "Temperature", exact: true });
  const fold = inspector(page).getByRole("button", { name: /^Sampling temperature/ });
  await expect(fold.or(slider).first()).toBeVisible();
  if (!await slider.isVisible()) await fold.click();
  return slider;
}

function expectCopiedConversation(copy: any, original: any) {
  expect(copy.id).not.toBe(original.id);
  expect(copy.name).toBe(`${original.name} (copy)`);
  expect(copy.snapshot.tree.nodes).toHaveLength(original.snapshot.tree.nodes.length);
  const sourceIds = new Map(copy.snapshot.tree.nodes.map((node: any, index: number) => [node.id, original.snapshot.tree.nodes[index].id]));
  for (const node of copy.snapshot.tree.nodes) expect(original.snapshot.tree.nodes.some((source: any) => source.id === node.id)).toBe(false);
  const tree = copy.snapshot.tree;
  expect({
    ...copy,
    id: original.id, name: original.name, createdAt: original.createdAt, updatedAt: original.updatedAt,
    snapshot: { ...copy.snapshot, tree: {
      ...tree,
      root_id: sourceIds.get(tree.root_id), active_node_id: sourceIds.get(tree.active_node_id),
      nodes: tree.nodes.map((node: any) => ({ ...node, id: sourceIds.get(node.id), parent_id: node.parent_id === null ? null : sourceIds.get(node.parent_id) })),
      children_of: Object.fromEntries(Object.entries(tree.children_of).map(([parent, children]) => [sourceIds.get(parent), (children as string[]).map(id => sourceIds.get(id))])),
    } },
  }).toEqual(original);
}

test("chat backups download, import separately, and reopen the entire Loom", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "The worker requires OPFS; WebKit import/download is covered by the chat card test.");
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${devUrl}/app?fixture=1`);
  await downloadButton(page).click();
  await arrived(page);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("A complete local backup");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText("This is a deterministic local Drowse runtime fixture.");
  await waitForReply(page);
  const libraryUrl = `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts`;
  const original = await page.evaluate(async ({ libraryUrl, workspaceUrl }) => {
    const { conversationLibrary, flushConversationAutosave } = await import(libraryUrl);
    await flushConversationAutosave();
    const { captureConversationSnapshot } = await import(workspaceUrl);
    const snapshot = structuredClone(captureConversationSnapshot());
    const answer = snapshot.tree.nodes.find((node: any) => node.role === "assistant");
    if (!answer?.tokens.length) throw new Error("Generation did not capture token data");
    const branch = { ...structuredClone(answer), id: crypto.randomUUID(), notes: "Keep this alternate branch", starred: true };
    snapshot.tree.nodes.push(branch);
    snapshot.tree.children_of[branch.parent_id].push(branch.id);
    snapshot.tree.children_of[branch.id] = [];
    return conversationLibrary.create({ name: "Backup experiment", avatarSeed: "backup-avatar", snapshot });
  }, { libraryUrl, workspaceUrl: `/@fs${dashboardSource}/lib/conversationWorkspace.ts` });
  await page.goto(`${devUrl}/app?fixture=1`);
  const source = page.locator(`[data-saved-conversation="${original.id}"]`);
  await expect(source).toBeVisible();
  const downloading = page.waitForEvent("download");
  await chatAction(page, source, "Backup experiment", "Download");
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Backup-experiment.drowsechat");
  const text = await readStreamText(await download.createReadStream());
  const backup = JSON.parse(text);
  expect(backup.conversation).toEqual(original);
  const records = () => page.evaluate(async url => (await (await import(url)).conversationLibrary.list()).conversations, libraryUrl);
  const before = await records();
  const fileInput = page.getByLabel("Chat files to import", { exact: true });
  await fileInput.setInputFiles({ name: download.suggestedFilename(), mimeType: "application/json", buffer: Buffer.from(text) });
  await expect(page.getByRole("status").filter({ hasText: "“Backup experiment” is here already." })).toBeVisible();
  expect(await records()).toEqual(before);
  await page.getByRole("button", { name: "Make a copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "“Backup experiment (copy)” is a copy." })).toBeVisible();
  const after = await records();
  expect(after).toHaveLength(before.length + 1);
  const imported = after.find((record: any) => record.name === `${original.name} (copy)` && record.id !== original.id)!;
  expectCopiedConversation(imported, original);
  expect(after.find((record: any) => record.id === original.id)).toEqual(original);
  backup.conversation.name = "Damaged copy";
  await fileInput.setInputFiles({ name: "damaged.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole("alert")).toContainText("integrity check");
  expect(await records()).toEqual(after);
  await page.reload();
  const card = page.locator(`[data-saved-conversation="${imported.id}"]`);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async ({ url, theme }) => (await import(url)).setTheme(theme), { url: themeUrl, theme });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await card.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await settle(page);
    const accessibility = await new AxeBuilder({ page }).include("#saved-chats").analyze();
    expect(accessibility.violations).toEqual([]);
  }
  await card.locator("button").filter({ hasText: "Backup experiment (copy)" }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.locator("main#main")).not.toHaveAttribute("aria-busy", "true");
  const restored = await page.evaluate(async url => (await import(url)).apiTree.get(), servicesUrl);
  expect({ ...restored, session_id: imported.snapshot.tree.session_id, rev: imported.snapshot.tree.rev }).toEqual(imported.snapshot.tree);
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText("A complete local backup");
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Continue only the imported copy");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => page.evaluate(async url => (await (await import(url)).apiTree.get()).nodes.length, servicesUrl)).toBe(original.snapshot.tree.nodes.length + 2);
  await waitForReply(page);
  await page.evaluate(async url => (await import(url)).flushConversationAutosave(), libraryUrl);
  const continued = await records();
  expect(continued.find((record: any) => record.id === original.id)).toEqual(original);
  expect(continued.find((record: any) => record.id === imported.id).snapshot.tree.nodes).toHaveLength(original.snapshot.tree.nodes.length + 2);
});

test("Your chats from the Menu keeps the conversation, and pressing its row restores it", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Headless WebKit rejects OPFS; chat restoration requires persistent worker storage.");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`${devUrl}/app?fixture=1`);
  await downloadButton(page).click();
  await arrived(page);
  await sendMessage(page, "Remember this path when I go home.");
  const reply = await page.locator(".msg .dw-said").last().innerText();
  await returnToChats(page);
  await expect(page.locator(".shell")).toHaveCount(0);
  await expect(chatsHeading(page)).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator("[data-saved-conversation] button").filter({ hasText: "Remember this path when I go home." }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText("Remember this path when I go home.");
  await expect(page.locator(".msg .dw-said").last()).toHaveText(reply);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // The way in's header leaves once the workbench is up.
  await expect(page.locator(".door-top")).toHaveCount(0);
  await returnToChats(page);
  await expect(page.locator(".shell")).toHaveCount(0);
});

test("header download confirms filename and exact backup size without changing the chat", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await workbench(page);
  await sendMessage(page, "Preserve this chat in the backup.");
  const before = await page.evaluate(async url => (await import(url)).captureConversationSnapshot(), sourceUrl("lib/conversationWorkspace.ts"));
  await openMenuItem(page, "Download chat");
  const dialog = page.getByRole("dialog", { name: "Download chat", exact: true });
  await expect(dialog.getByLabel("File name", { exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await openMenuItem(page, "Download chat");
  const filename = dialog.getByLabel("File name", { exact: true });
  await filename.fill("   ");
  await expect(dialog.getByRole("button", { name: "Download", exact: true })).toBeDisabled();
  await filename.fill("My backup.drowse-chat.json");
  const size = Number(await dialog.getByLabel("Backup size").getAttribute("data-bytes"));
  expect(size).toBeGreaterThan(0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async ({ url, theme }) => (await import(url)).setTheme(theme), { url: themeUrl, theme });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
  const pendingDownload = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe("My-backup.drowsechat");
  const bytes = await readStreamBuffer(await download.createReadStream());
  expect(bytes.byteLength).toBe(size);
  const backup = JSON.parse(bytes.toString());
  expect(backup.format).toBe("drowse-chat-backup");
  expect(backup.conversation.snapshot.tree).toEqual(before.tree);
  expect(backup.conversation.snapshot.samplingState).toEqual(before.samplingState);
  expect(backup.conversation.name).not.toBe("My backup.drowse-chat.json");
  await expect(dialog).toHaveCount(0);
});

test("model reset preserves chats and restores defaults after reopening", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Persistent worker storage requires OPFS.");
  await openFixtureWorkbench(page);
  await sendMessage(page, "Keep this conversation after reset.");
  const slider = await temperature(page);
  const original = await slider.inputValue();
  await slider.focus();
  await page.keyboard.press("End");
  const changed = await slider.inputValue();
  expect(changed).not.toBe(original);
  await openMenuItem(page, "System prompt");
  const prompt = toolDialog(page, "System prompt");
  await prompt.locator("textarea").fill("Use a changed system prompt.");
  await prompt.getByRole("button", { name: /^Save/ }).click();
  await page.reload();
  await arrived(page);
  await temperature(page);
  await expect(slider).toHaveValue(changed);
  await selectRoom(page, "Model");
  const reset = page.locator("main .reset-settings.full");
  await reset.getByRole("button", { name: "Reset settings", exact: true }).click();
  await reset.getByRole("button", { name: "Cancel", exact: true }).click();
  await reset.getByRole("button", { name: "Reset settings", exact: true }).click();
  await reset.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(reset.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await selectRoom(page, "Workbench");
  await temperature(page);
  await expect(slider).toHaveValue(original);
  await openMenuItem(page, "System prompt");
  await expect(toolDialog(page, "System prompt").locator("textarea")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText("Keep this conversation after reset.");
});

// (The open chat saves itself once more as it closes, so it could come back after everything is removed.)
test("removing everything in Settings removes the chats, the open one too", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Persistent worker storage requires OPFS.");
  await openFixtureWorkbench(page);
  await sendMessage(page, "A chat to be removed");
  const kept = () => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open("drowse-saved-conversations"); open.onsuccess = () => resolve(open.result); });
    const count = await new Promise<number>((resolve) => { const all = database.transaction("conversations").objectStore("conversations").count(); all.onsuccess = () => resolve(all.result); });
    database.close();
    return count;
  });
  await expect.poll(kept).toBe(1);
  await openMenuItem(page, "Settings");
  await page.getByRole("button", { name: "Remove all", exact: true }).click();
  await page.locator(".ask").getByRole("button", { name: "Remove all", exact: true }).click();
  await expect.poll(kept).toBe(0);
  await page.waitForTimeout(1500);
  expect(await kept()).toBe(0);
});

test("model settings end with the versioned Drowse footer", async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await workbench(page);
  await selectRoom(page, "Model");
  const footer = page.getByRole("contentinfo", { name: "About Drowse" }).or(page.locator(".product-footer"));
  await expect(footer.locator(".wordmark")).toHaveText("Drowse");
  await expect(footer.locator(".version")).toHaveText("v 0.1");
  await expect(footer).toContainText("© 2026 Drowse Contributors");
  await expect(footer).toContainText("GNU AGPL v3 or later");
  await expect(footer.locator('a[href="/LICENSE"]')).toHaveCount(0);
  // This hosted build serves both pages under the same project base.
  await expect(footer.getByRole("link", { name: "Contribute" })).toHaveAttribute("href", "/contribute");
  await expect(footer.getByRole("link", { name: "Credits" })).toHaveAttribute("href", "/credits");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(async ({ url, theme }) => (await import(url)).setTheme(theme), { url: themeUrl, theme });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await footer.scrollIntoViewIfNeeded();
      await expect(footer).toBeInViewport();
      expect(await footer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await settle(page);
      expect((await new AxeBuilder({ page }).include(".product-footer").analyze()).violations).toEqual([]);
    }
  }
});

test.describe("saved chat card interactions", () => {
  test.use({ hasTouch: false, isMobile: false });
  test("chat names edit in place and backups round-trip from the card", async ({ page }) => {
    const mountHome = () => page.evaluate(async ({ home, saved, stores, workspace }) => {
      const [{ default: HostedHome }, { mount }, { conversationLibrary, registerConversationAutosave }, { sessionState }, { captureConversationSnapshot }] = await Promise.all([
        import(home), import("/e2e/svelte-runtime.ts"), import(saved), import(stores), import(workspace),
      ]);
      if (!(await conversationLibrary.hasAny())) {
        await conversationLibrary.create({ name: "Chat 1", snapshot: captureConversationSnapshot() });
      }
      registerConversationAutosave(async () => {});
      const modelId = sessionState.info.model_id;
      document.body.replaceChildren();
      const target = document.createElement("div");
      document.body.append(target);
      mount(HostedHome, { target, props: {
        controller: { capabilities: () => ({ signals: { appleMobile: false } }), open: async () => {}, check: async () => {} },
        snapshot: { phase: "supported", models: [{ id: modelId, modelId, name: "Qwen3 1.7B", setupComplete: true, fit: "recommended" }], download: { available: true, phase: "idle", reason: "Ready" }, runtime: { available: true }, storage: { persisted: true } },
        onChooseModels() {},
      } });
    }, { home: `/@fs${resolve("src/hosted/ui/HostedHome.svelte")}`, saved: `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts`, stores: `/@fs${dashboardSource}/lib/stores.svelte.ts`, workspace: `/@fs${dashboardSource}/lib/conversationWorkspace.ts` });
    await workbench(page);
    await page.getByRole("textbox", { name: /^Compose as / }).fill("Hello, I love marmots!");
    await page.getByRole("button", { name: /^(Send|Generate reply)$/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Response complete." })).toBeVisible();
    await waitForReply(page);
    await mountHome();
    const card = page.locator("[data-saved-conversation]").first();
    await expect(card).toBeVisible();
    await expect(card.locator("time")).toHaveText(/^\d{1,2}:\d{2}/);
    await expect(card).toContainText("Qwen3 1.7B");
    const chatName = card.locator("b");
    const first = await chatName.innerText();
    const rename = () => chatAction(page, card, current, "Rename");
    let current = first;
    const input = card.getByRole("textbox", { name: "A name for this chat", exact: true });
    await rename();
    await expect(input).toBeFocused();
    await input.fill("Discard this");
    await input.press("Escape");
    await expect(chatName).toHaveText(first);
    await card.getByRole("button", { name: `More for “${first}”`, exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Rename", exact: true }).press("Enter");
    await input.fill(" ");
    await input.press("Enter");
    await expect(chatName).toHaveText(first);
    await rename();
    await input.fill("Marmot notes");
    await input.press("Enter");
    await expect(chatName).toHaveText("Marmot notes");
    current = "Marmot notes";
    await rename();
    await input.fill(" ");
    await chatsHeading(page).click();
    await expect(chatName).toHaveText("Marmot notes");
    await rename();
    await input.fill("Marmot research");
    await chatsHeading(page).click();
    await expect(chatName).toHaveText("Marmot research");

    const timestamp = await card.locator("time").getAttribute("datetime");
    await card.getByRole("button", { name: "More for “Marmot research”", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card.locator("time")).toHaveAttribute("datetime", timestamp!);

    for (const width of [320, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.reload();
    await expect(page.locator(".shell")).toBeVisible();
    await mountHome();
    await expect(page.locator("[data-saved-conversation]").first().locator("b")).toHaveText("Marmot research");
    const downloading = page.waitForEvent("download");
    await chatAction(page, page.locator("[data-saved-conversation]").first(), "Marmot research", "Download");
    const download = await downloading;
    const text = await readStreamText(await download.createReadStream());
    const backup = JSON.parse(text);
    expect(backup.conversation.name).toBe("Marmot research");
    await page.getByLabel("Chat files to import", { exact: true }).setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect(page.getByRole("status").filter({ hasText: "“Marmot research” is here already." })).toBeVisible();
    await page.getByRole("button", { name: "Make a copy", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "“Marmot research (copy)” is a copy." })).toBeVisible();
    const imported = await page.evaluate(async ({ url, id }) => {
      const { conversations } = await (await import(url)).conversationLibrary.list();
      return conversations.find((record: any) => record.name === "Marmot research (copy)" && record.id !== id);
    }, { url: `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts`, id: backup.conversation.id });
    expectCopiedConversation(imported, backup.conversation);
  });
});
