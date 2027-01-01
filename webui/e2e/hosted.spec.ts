import {
  arrived,
  chatsHeading, downloadButton, composer, everyModel, inspectToken, inspector, openMenuItem, preferView, returnToChats, selectRoom,
  sendMessage, setAppearance, settle, sourceUrl, thisDevice, toolDialog,
} from "./workbench-navigation";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { text as readStreamText } from "node:stream/consumers";
import { test as pwaTest } from "./pwa-update-fixture";
import { resolve } from "node:path";
import { siteTitle } from "../scripts/site-metadata.mjs";
import { waitForReply } from "./workbench-navigation";

const devUrl = "http://127.0.0.1:4176";
const fixtureResponse = "This is a deterministic local Drowse runtime fixture.";
const toastModuleUrl = sourceUrl("lib/stores.svelte.ts");
const servicesUrl = sourceUrl("lib/runtime/services.ts");
const fixtureModelHashes = [
  "f85e180e7e8d61d1e225062424360dcc7b1997ce4c28233188af886d8511156f",
  "89ff00a0903817d42e9fddb23babfbc8d2956d5e9b044729074062d1dc41bb93",
] as const;
const fixturePackHashes = [
  "fb79e067d57e7def0b65653f5f6329db5db98144c88d61c59ff84c77f1696770",
  "e6386fbf77c663ac05ac0b296e441476ad8aa8f2cdc0c905b75f84a41e0bdb0c",
] as const;
const fixtureHashes = [...fixtureModelHashes, ...fixturePackHashes] as const;

const sendButton = (page: Page) => page.getByRole("button", { name: "Send", exact: true });

interface FixtureTokenReadoutRequest {
  service: string;
  method: string;
  args: unknown[];
}

async function installFixtureRpcProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const root = globalThis as typeof globalThis & {
      __drowseFixtureRpc?: {
        requests: Array<{ service: string; method: string; args: unknown[] }>;
        failNextFamily: "lens" | "sae" | "anatomy" | null;
      };
    };
    root.__drowseFixtureRpc = { requests: [], failNextFamily: null };
    const originalPostMessage = Worker.prototype.postMessage;
    Object.defineProperty(Worker.prototype, "postMessage", {
      configurable: true,
      value: function(this: Worker, message: unknown, transfer?: unknown): void {
        const request = message && typeof message === "object"
          ? message as {
              protocolVersion?: unknown;
              requestId?: unknown;
              command?: unknown;
              payload?: unknown;
            }
          : null;
        const payload = request?.payload && typeof request.payload === "object"
          ? request.payload as { service?: unknown; method?: unknown; args?: unknown }
          : null;
        if (
          request?.command === "request" && payload?.service === "instruments" &&
          (payload.method === "tokenReadout" || payload.method === "tokenAnatomy") && Array.isArray(payload.args)
        ) {
          const state = root.__drowseFixtureRpc!;
          const recorded = structuredClone(payload) as {
            service: string;
            method: string;
            args: unknown[];
          };
          state.requests.push(recorded);
          // A readout names its family first; the anatomy is the lens side of a runtime that has it.
          const family = recorded.method === "tokenAnatomy" ? "anatomy" : recorded.args[0];
          if (family === state.failNextFamily) {
            state.failNextFamily = null;
            queueMicrotask(() => {
              this.dispatchEvent(new MessageEvent("message", {
                data: {
                  protocolVersion: request.protocolVersion,
                  kind: "response",
                  requestId: request.requestId,
                  ok: false,
                  error: {
                    code: "FIXTURE_REPLAY_FAILED",
                    message: "Fixture token replay failed. Reopen the model and try again.",
                    recoverable: true,
                    status: 409,
                  },
                },
              }));
            });
            return;
          }
        }
        Reflect.apply(
          originalPostMessage,
          this,
          transfer === undefined ? [message] : [message, transfer],
        );
      },
    });
  });
}

async function installFixtureTreeDeleteFailure(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const root = globalThis as typeof globalThis & {
      __drowseFailNextTreeDelete?: boolean;
    };
    root.__drowseFailNextTreeDelete = false;
    const originalPostMessage = Worker.prototype.postMessage;
    Object.defineProperty(Worker.prototype, "postMessage", {
      configurable: true,
      value: function(this: Worker, message: unknown, transfer?: unknown): void {
        const request = message && typeof message === "object"
          ? message as {
              protocolVersion?: unknown;
              requestId?: unknown;
              command?: unknown;
              payload?: unknown;
            }
          : null;
        const payload = request?.payload && typeof request.payload === "object"
          ? request.payload as { service?: unknown; method?: unknown }
          : null;
        if (
          root.__drowseFailNextTreeDelete && request?.command === "request" &&
          payload?.service === "tree" && payload.method === "delete"
        ) {
          root.__drowseFailNextTreeDelete = false;
          queueMicrotask(() => {
            this.dispatchEvent(new MessageEvent("message", {
              data: {
                protocolVersion: request.protocolVersion,
                kind: "response",
                requestId: request.requestId,
                ok: false,
                error: {
                  code: "MUTATION_DURING_GENERATION",
                  message: "cannot delete_subtree on a node inside an in-flight generation's reservation",
                  recoverable: true,
                  status: 409,
                },
              },
            }));
          });
          return;
        }
        Reflect.apply(
          originalPostMessage,
          this,
          transfer === undefined ? [message] : [message, transfer],
        );
      },
    });
  });
}

async function openModelAndStorage(page: Page): Promise<Locator> {
  await selectRoom(page, "Model");
  const modelControls = page.getByRole("region", { name: "Model controls", exact: true });
  await expect(modelControls).toBeVisible();
  await modelControls.getByRole("button", { name: "Storage and downloads" }).click();
  return modelControls;
}

function downloadedPackRow(drawer: Locator, packId: string): Locator {
  const section = drawer.getByRole("heading", { name: "Downloaded additions" })
    .locator("..");
  return section.locator(`li[data-pack-id="${packId}"]`);
}

async function attemptPackDeletion(row: Locator): Promise<void> {
  await row.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Delete tool", exact: true }).click();
}

const loomPage = (page: Page): Locator => page.locator("section.loom-page");
/** The map's passages: each thing said, answers that begin alike drawn as one up to where they part. */
const passages = (page: Page): Locator => loomPage(page).getByRole("tree", { name: "Passages" }).getByRole("treeitem");

async function loomView(page: Page, name: "Map" | "Path" | "Options" | "Starred"): Promise<void> {
  await loomPage(page).getByRole("group", { name: "Loom views" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

/** A passage's own menu, by right-click. */
async function passageMenu(page: Page, passage: Locator): Promise<Locator> {
  // The passages are only drawn: the map itself takes the press, once the view has come to rest.
  let was = "";
  await expect.poll(async () => {
    const at = JSON.stringify(await passage.boundingBox()), still = at === was;
    was = at;
    return still;
  }, { intervals: [300] }).toBe(true);
  const box = (await passage.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
  const menu = page.getByRole("menu", { name: "Turn actions", exact: true });
  await expect(menu).toBeVisible();
  return menu;
}

async function loomAction(page: Page, name: string): Promise<void> {
  await loomPage(page).getByRole("button", { name: "Loom actions", exact: true }).click();
  await page.getByRole("menu", { name: "Loom actions", exact: true }).getByRole("menuitem", { name, exact: true }).click();
}

/** One of the Inspector's folded instruments, opened. */
async function instrument(page: Page, name: "Lens" | "Features" | "Concept probes" | "Sampling"): Promise<Locator> {
  const fold = inspector(page).getByRole("region", { name: new RegExp(`^${name}\\b`) });
  const head = fold.getByRole("heading", { level: 3 }).getByRole("button");
  if (await head.getAttribute("aria-expanded") !== "true") await head.click();
  return fold;
}

/** A section of the Artifacts room, in its list at the left. */
const artifactsSection = (page: Page, name: string): Locator => page
  .getByRole("navigation", { name: "Artifacts sections", exact: true }).getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The fixture model's row in the list of all models, opened: what comes with it, its source and its license. */
async function modelRow(page: Page): Promise<Locator> {
  await everyModel(page);
  const row = page.getByRole("list", { name: "Chat models" }).getByRole("listitem").filter({ hasText: "Qwen3 1.7B fixture" });
  await row.getByRole("button", { name: "Qwen3 1.7B fixture: more about it", exact: true }).click();
  return row;
}

/** Opens the Loom page's Map (the Thread's Map entry), or returns to the conversation. */
async function openWorkspace(page: Page, name: "Conversation" | "Branches") {
  const loom = loomPage(page);
  if (name === "Conversation") {
    if (await loom.isVisible()) await page.getByRole("button", { name: "Back to the conversation", exact: true }).click();
    await expect(composer(page)).toBeVisible();
    return;
  }
  if (await loom.isVisible()) return loomView(page, "Map");
  const map = page.getByRole("complementary", { name: "Thread", exact: true }).getByRole("button", { name: "Map", exact: true });
  if (!await map.isVisible()) await page.getByRole("button", { name: "Thread", exact: true }).click();
  await map.click();
  await expect(loom).toBeVisible();
}

async function openTranscriptDrawer(page: Page): Promise<Locator> {
  await openMenuItem(page, "Transcript");
  const drawer = toolDialog(page, "Transcript");
  await expect(drawer).toBeVisible();
  return drawer;
}

/** The first visit, in the Technical view: one button downloads the suited model and the app opens. */
async function openFixtureWorkbench(page: Page, extraQuery = ""): Promise<void> {
  await preferView(page);
  await page.goto(`${devUrl}/app?fixture=1${extraQuery}`);
  await downloadButton(page).click();
  await arrived(page);
}

async function openInstalledFixtureWorkbench(page: Page): Promise<void> {
  await page.goto(`${devUrl}/app?fixture=1&reopen=1`);
  await arrived(page);
  await expect(page.getByRole("heading", { name: "This device is ready" })).toHaveCount(0);
}

async function setFixtureTokenDelay(page: Page, delay: number): Promise<void> {
  const worker = page.workers().find(worker => worker.url().includes("fixtureBrowser.worker"));
  expect(worker).toBeDefined();
  await worker!.evaluate(delay => {
    const scope = globalThis as typeof globalThis & {
      __drowseFixtureSetTimeout?: typeof setTimeout;
    };
    const original = scope.__drowseFixtureSetTimeout ?? globalThis.setTimeout;
    scope.__drowseFixtureSetTimeout = original;
    globalThis.setTimeout = ((handler, timeout, ...args) => Reflect.apply(
      original,
      globalThis,
      [handler, timeout === 35 ? delay : timeout, ...args],
    )) as typeof setTimeout;
  }, delay);
}

async function continueFromChatHome(page: Page): Promise<void> {
  await expect(chatsHeading(page)).toHaveText("Chats");
  await page.getByRole("main").getByRole("button", { name: "New chat", exact: true }).click();
}

async function savedConversationAvatarSeed(page: Page, name: string): Promise<string | null> {
  return page.evaluate((conversationName) => new Promise<string | null>((resolveSeed, rejectSeed) => {
    const open = indexedDB.open("drowse-saved-conversations");
    open.onerror = () => rejectSeed(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const request = database.transaction("conversations", "readonly")
        .objectStore("conversations")
        .getAll();
      request.onerror = () => {
        database.close();
        rejectSeed(request.error);
      };
      request.onsuccess = () => {
        database.close();
        const record = (request.result ?? []).find(
          (candidate: { name?: string }) => candidate.name === conversationName,
        ) as { avatarSeed?: string } | undefined;
        resolveSeed(record?.avatarSeed ?? null);
      };
    };
  }), name);
}

test("chats autosave, rename on Your chats, and survive Loom cuts and clearing", async ({ page }) => {
  await openFixtureWorkbench(page);
  const libraryUrl = sourceUrl("lib/stores/savedConversations.svelte.ts");
  const records = () => page.evaluate(async url => (await import(url)).conversationLibrary.list(), libraryUrl);
  await sendMessage(page, "Automatic marmot notes");
  await expect.poll(async () => (await records()).conversations.length).toBe(1);
  const original = (await records()).conversations[0];
  // A chat takes its first words for its name.
  expect(original.name).toBe("Automatic marmot notes");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await returnToChats(page);
  const card = page.locator(`[data-saved-conversation="${original.id}"]`);
  // (A menu closes when the page is scrolled, and that is done for a press that has to be tried again.)
  await expect(async () => {
    const rename = page.getByRole("menuitem", { name: "Rename", exact: true });
    if (!await rename.isVisible()) await card.getByRole("button", { name: /^More for / }).click();
    await rename.click({ timeout: 3_000 });
  }).toPass();
  await card.getByRole("textbox", { name: "A name for this chat", exact: true }).fill("My automatic chat");
  await card.getByRole("textbox", { name: "A name for this chat", exact: true }).press("Enter");
  await card.locator("button.open").click();
  await expect(chatsHeading(page)).toHaveCount(0);
  await expect(composer(page)).toBeVisible();
  await expect(page.locator(".chat[aria-label='Chat']").getByText("Automatic marmot notes", { exact: true })).toBeVisible();
  await sendMessage(page, "Add a second turn");
  await expect.poll(async () => (await records()).conversations[0].snapshot.tree.nodes.length).toBeGreaterThan(original.snapshot.tree.nodes.length);
  const updated = (await records()).conversations[0];
  expect(updated.id).toBe(original.id);
  expect(updated.name).toBe("My automatic chat");

  await openWorkspace(page, "Branches");
  await loomAction(page, "Cut this branch…");
  const cutDialog = page.getByRole("dialog", { name: "Delete branch", exact: true });
  await expect(cutDialog).toContainText("Earlier turns and sibling branches stay");
  await cutDialog.getByRole("button", { name: /^cancel$/i }).click();
  expect((await records()).conversations[0].snapshot.tree.nodes.length).toBe(updated.snapshot.tree.nodes.length);
  await loomAction(page, "Cut this branch…");
  await cutDialog.getByRole("button", { name: "Delete branch", exact: true }).click();
  await expect(cutDialog).not.toBeVisible();
  await expect.poll(async () => (await records()).conversations[0].snapshot.tree.nodes.length).toBe(updated.snapshot.tree.nodes.length - 1);
  await loomAction(page, "Clear the loom…");
  const clearDialog = page.getByRole("dialog", { name: "Clear loom", exact: true });
  await clearDialog.getByRole("button", { name: /^cancel$/i }).click();
  await loomAction(page, "Clear the loom…");
  await clearDialog.getByRole("button", { name: "Save and clear loom", exact: true }).click();
  await expect(clearDialog).not.toBeVisible();
  expect((await records()).conversations).toHaveLength(1);
  await openWorkspace(page, "Conversation");
  await sendMessage(page, "A separate chat");
  await expect.poll(async () => (await records()).conversations.length).toBe(2);
  await returnToChats(page);
  await page.reload();
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(2);
  await expect(page.locator(`[data-saved-conversation="${original.id}"]`)).toContainText("My automatic chat");
});

test("autosave failures are visible and retry preserves the same chat", async ({ page }) => {
  await openFixtureWorkbench(page);
  const libraryUrl = sourceUrl("lib/stores/savedConversations.svelte.ts");
  const records = () => page.evaluate(async url => {
    const { conversationLibrary } = await import(url);
    const { conversations } = await conversationLibrary.list();
    return Promise.all(conversations.map((record: { id: string }) => conversationLibrary.get(record.id)));
  }, libraryUrl);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Keep this safe");
  await sendButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Response complete." })).toBeVisible();
  await expect.poll(async () => (await records())[0]?.snapshot.tree.nodes.some((node: { role: string; text: string }) => node.role === "assistant" && node.text === fixtureResponse)).toBe(true);
  await expect(page.locator("header.dw-top")).not.toContainText(/Autosaved|Saving chat/);
  const original = await page.evaluate(async url => {
    const { conversationLibrary } = await import(url);
    const record = await conversationLibrary.get((await conversationLibrary.list()).conversations[0].id);
    const originalPut = IDBObjectStore.prototype.put;
    (window as any).__restoreAutosave = () => { IDBObjectStore.prototype.put = originalPut; };
    IDBObjectStore.prototype.put = function(...args) {
      if (this.name === "conversations") throw new DOMException("Storage is full", "QuotaExceededError");
      return originalPut.apply(this, args);
    };
    return record;
  }, libraryUrl);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Save this next reply too");
  await sendButton(page).click();
  const failure = page.getByRole("alert").filter({ has: page.getByRole("button", { name: "Try again", exact: true }) });
  await expect(failure).toBeVisible();
  const beforeRetry = await records();
  expect(beforeRetry).toHaveLength(1);
  expect(beforeRetry[0].snapshot.tree.nodes.length).toBe(original.snapshot.tree.nodes.length);
  await page.evaluate(() => (window as any).__restoreAutosave());
  await failure.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(failure).toHaveCount(0);
  await expect.poll(async () => (await records())[0].snapshot.tree.nodes.length).toBeGreaterThan(original.snapshot.tree.nodes.length);
  const recovered = await records();
  expect(recovered).toHaveLength(1);
  expect(recovered[0].id).toBe(original.id);
  expect(recovered[0].snapshot.tree.nodes.length).toBeGreaterThan(original.snapshot.tree.nodes.length);
});

test("saved chats persist, rename in the library, and delete only after confirmation", async ({ page }) => {
  await openFixtureWorkbench(page);
  await sendMessage(page, "What do marmots do in winter?");
  await openMenuItem(page, "Save chat");
  const saveDrawer = toolDialog(page, "Save chat");
  await saveDrawer.getByRole("textbox", { name: "Name" }).fill("Marmot field notes");
  await saveDrawer.getByRole("button", { name: /^(Save|Update)$/ }).click();
  await expect(saveDrawer).not.toBeVisible();

  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(chatsHeading(page)).toHaveText("Chats");
  const savedHomeCard = page.locator("[data-saved-conversation]").filter({ hasText: "Marmot field notes" });
  await savedHomeCard.locator("button.open").click();
  await expect(chatsHeading(page)).toHaveCount(0);
  await expect(composer(page)).toBeVisible();
  await expect(page.locator(".chat[aria-label='Chat']").getByText("What do marmots do in winter?", { exact: true })).toBeVisible();

  await openMenuItem(page, "Saved chats");
  let libraryDrawer = toolDialog(page, "Saved chats");
  let card = libraryDrawer.getByRole("list", { name: /^Saved conversations/ }).locator("[data-saved-conversation]").first();
  await expect(card).toBeVisible();
  // A chat has the same menu on every list of them.
  const act = async (name: string) => { await card.getByRole("button", { name: /^More for / }).click(); await card.getByRole("menuitem", { name, exact: true }).click(); };
  await act("Rename");
  await card.getByRole("textbox", { name: "A name for this chat" }).fill("Hibernation notes");
  await page.keyboard.press("Enter");
  await expect(card.getByText("Hibernation notes", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(libraryDrawer).not.toBeVisible();

  await openMenuItem(page, "Saved chats");
  libraryDrawer = toolDialog(page, "Saved chats");
  card = libraryDrawer.locator("[data-saved-conversation]").first();
  await expect(card.getByText(/open now$/)).toBeVisible();
  await act("Delete");
  await expect(card.getByRole("group", { name: "Delete this chat?" })).toBeVisible();
  await card.getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(card.getByText("Hibernation notes", { exact: true })).toBeVisible();
  await act("Delete");
  await card.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("saved chat cards keep summaries and open or export the latest stored transcript", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Original saved prompt");
  await sendButton(page).click();
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText(fixtureResponse);
  await expect.poll(() => page.evaluate(async (url) => (await import(url)).genStatus.active, toastModuleUrl))
    .toBe(false);
  const recordId = await page.evaluate(async ({ storesUrl, workspaceUrl }) => {
    const { conversationLibrary } = await import(storesUrl);
    const { captureConversationSnapshot } = await import(workspaceUrl);
    const snapshot = structuredClone(captureConversationSnapshot());
    snapshot.tree.root_id = `saved-${snapshot.tree.root_id}`;
    snapshot.tree.active_node_id = `saved-${snapshot.tree.active_node_id}`;
    snapshot.tree.nodes = snapshot.tree.nodes.map((node: any) => ({ ...node, id: `saved-${node.id}`, parent_id: node.parent_id === null ? null : `saved-${node.parent_id}` }));
    snapshot.tree.children_of = Object.fromEntries(Object.entries(snapshot.tree.children_of).map(([id, children]) => [`saved-${id}`, (children as string[]).map(child => `saved-${child}`)]));
    const record = await conversationLibrary.create({ name: "Fresh transcript", snapshot });
    const originalGetAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function(...args) {
      if (this.name === "conversations") throw new Error("Saved chat browsing must not bulk-load transcripts");
      return Reflect.apply(originalGetAll, this, args);
    };
    try {
      const summaries = await conversationLibrary.listSummaries();
      if (summaries.issues.length || !summaries.conversations.some((summary: any) => summary.id === record.id) ||
        summaries.conversations.some((summary: any) => "snapshot" in summary) || !await conversationLibrary.hasAny()) {
        throw new Error("Invalid saved chat summary");
      }
    } finally {
      IDBObjectStore.prototype.getAll = originalGetAll;
    }
    return record.id as string;
  }, { storesUrl: toastModuleUrl, workspaceUrl: sourceUrl("lib/conversationWorkspace.ts") });

  const changeStoredPrompt = async (text: string) => {
    await page.evaluate(async ({ storesUrl, id, text }) => {
      const { conversationLibrary } = await import(storesUrl);
      const record = await conversationLibrary.get(id);
      record.snapshot.tree.nodes.find((node: { role: string }) => node.role === "user").text = text;
      await conversationLibrary.update(id, { snapshot: record.snapshot });
    }, { storesUrl: toastModuleUrl, id: recordId, text });
  };
  await openMenuItem(page, "Saved chats");
  const drawer = toolDialog(page, "Saved chats");
  const card = drawer.locator(`[data-saved-conversation="${recordId}"]`);
  await expect(card).toBeVisible();
  await changeStoredPrompt("Updated after opening the library");
  const downloading = page.waitForEvent("download");
  await card.getByRole("button", { name: /^More for / }).click();
  await card.getByRole("menuitem", { name: "Download", exact: true }).click();
  const download = await downloading;
  const exported = JSON.parse(await readStreamText(await download.createReadStream()));
  expect(exported.conversation.snapshot.tree.nodes.find((node: { role: string }) => node.role === "user").text)
    .toBe("Updated after opening the library");

  await changeStoredPrompt("Latest prompt when opening the chat");
  await card.locator("button.open").click();
  await expect(drawer).not.toBeVisible();
  await expect(page.locator('.chat[aria-label="Chat"]')).toContainText("Latest prompt when opening the chat");
});

async function fixtureInstallIds(page: Page): Promise<string[]> {
  return page.evaluate(() => new Promise<string[]>((resolveInstalls, rejectInstalls) => {
    const open = indexedDB.open("drowse-hosted-runtime", 5);
    open.onerror = () => rejectInstalls(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const request = database.transaction("installs", "readonly")
        .objectStore("installs")
        .getAll();
      request.onerror = () => {
        database.close();
        rejectInstalls(request.error);
      };
      request.onsuccess = () => {
        database.close();
        resolveInstalls(
          (request.result ?? []).map((install: { id: string }) => install.id).sort(),
        );
      };
    };
  }));
}

async function fixtureStorageSnapshot(page: Page) {
  return page.evaluate(async (hashes) => {
    const installs = await new Promise<Array<{
      id: string;
      kind: string;
      objectHashes: string[];
    }>>((resolveInstalls, rejectInstalls) => {
      const open = indexedDB.open("drowse-hosted-runtime", 5);
      open.onerror = () => rejectInstalls(open.error);
      open.onsuccess = () => {
        const database = open.result;
        const request = database.transaction("installs", "readonly")
          .objectStore("installs")
          .getAll();
        request.onerror = () => {
          database.close();
          rejectInstalls(request.error);
        };
        request.onsuccess = () => {
          database.close();
          resolveInstalls(request.result ?? []);
        };
      };
    });
    const storage = navigator.storage as StorageManager & {
      getDirectory(): Promise<FileSystemDirectoryHandle>;
    };
    const root = await storage.getDirectory();
    const objects = await (await root.getDirectoryHandle("drowse"))
      .getDirectoryHandle("objects");
    const sizes: Record<string, number> = {};
    for (const hash of hashes) {
      const file = await (await objects.getFileHandle(`${hash}.data`)).getFile();
      sizes[hash] = file.size;
    }
    const names: string[] = [];
    const iterable = objects as FileSystemDirectoryHandle & {
      entries(): AsyncIterable<[string, FileSystemHandle]>;
    };
    for await (const [name, handle] of iterable.entries()) {
      if (handle.kind === "file") names.push(name);
    }
    names.sort();
    return {
      install: installs.find((candidate) => candidate.id === "qwen3-1.7b-fixture") ?? null,
      installs,
      sizes,
      names,
    };
  }, fixtureHashes);
}

async function fixtureDeletionSnapshot(page: Page) {
  return page.evaluate(async (hashes) => {
    const read = <T>(databaseName: string, version: number, storeName: string, key: string) =>
      new Promise<T | null>((resolveRecord, rejectRecord) => {
        const open = indexedDB.open(databaseName, version);
        open.onerror = () => rejectRecord(open.error);
        open.onsuccess = () => {
          const database = open.result;
          const request = database.transaction(storeName, "readonly")
            .objectStore(storeName)
            .get(key);
          request.onerror = () => {
            database.close();
            rejectRecord(request.error);
          };
          request.onsuccess = () => {
            database.close();
            resolveRecord(request.result ?? null);
          };
        };
      });
    const readAll = <T>(databaseName: string, version: number, storeName: string) =>
      new Promise<T[]>((resolveRecords, rejectRecords) => {
        const open = indexedDB.open(databaseName, version);
        open.onerror = () => rejectRecords(open.error);
        open.onsuccess = () => {
          const database = open.result;
          const request = database.transaction(storeName, "readonly")
            .objectStore(storeName)
            .getAll();
          request.onerror = () => {
            database.close();
            rejectRecords(request.error);
          };
          request.onsuccess = () => {
            database.close();
            resolveRecords(request.result ?? []);
          };
        };
      });
    const [install, session, installs] = await Promise.all([
      read("drowse-hosted-runtime", 5, "installs", "qwen3-1.7b-fixture"),
      read("drowse-hosted-sessions", 4, "sessions", "qwen3-1.7b-fixture"),
      readAll<{ id: string; kind: string }>("drowse-hosted-runtime", 5, "installs"),
    ]);
    const storage = navigator.storage as StorageManager & {
      getDirectory(): Promise<FileSystemDirectoryHandle>;
    };
    const root = await storage.getDirectory();
    const objects = await (await root.getDirectoryHandle("drowse"))
      .getDirectoryHandle("objects");
    const remaining: string[] = [];
    for (const hash of hashes) {
      try {
        await objects.getFileHandle(`${hash}.data`);
        remaining.push(hash);
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
      }
    }
    return {
      install,
      session,
      packIds: installs.filter((candidate) => candidate.kind === "pack")
        .map((candidate) => candidate.id)
        .sort(),
      remaining,
    };
  }, fixtureHashes);
}

test("landing page routes into the hosted app", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");

  await expect(page).toHaveTitle(siteTitle);
  await expect(
    page.getByRole("heading", { name: /See inside your model/ }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first()).toHaveAttribute(
    "href",
    "/app",
  );
  await expect(page.locator(".trust-line")).toContainText("Open source. The model runs on your device and your work stays there.");
  await expect(page.locator(".trust-line").getByRole("link", { name: "What leaves your device" })).toHaveAttribute("href", "/privacy");
  const requirement = page.locator("main [data-webgpu]");
  await expect(requirement).toHaveAttribute("data-webgpu", /^(available|unavailable)$/);
  await expect(requirement).toHaveText(await requirement.getAttribute("data-webgpu") === "available"
    ? "This browser has it."
    : "This browser doesn't have it yet.");
  await expect(page.getByRole("button", { name: "Pause background animation", exact: true })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  expect(pageErrors).toEqual([]);
});

test("model storage notice retries protection without repeating instructions or reinstalling", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, "persist", { configurable: true, value: async () => sessionStorage.getItem("test-grant") === "yes" });
    Object.defineProperty(navigator.storage, "persisted", { configurable: true, value: async () => false });
  });
  await page.route("**/fixtureBrowser.worker.ts*", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/persisted:\s*true/g, "persisted: false") });
  });
  await openFixtureWorkbench(page);
  await page.goto(`${devUrl}/app?fixture=1&choose=1`);
  const device = await thisDevice(page);
  const protect = device.getByRole("button", { name: "Protect it", exact: true });
  await expect(protect).toHaveCount(1);
  await protect.click();
  // A refusal is said once, where the button was; loading the page again offers it again.
  await expect(device).toContainText("The browser said no for now.");
  await expect(device).toContainText("Keep a backup of your chats");
  await expect(protect).toHaveCount(0);
  await expect(device.getByText(/clear models and chats/)).toHaveCount(1);
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await device.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.evaluate(() => sessionStorage.setItem("test-grant", "yes"));
  await page.reload();
  await thisDevice(page);
  await protect.click();
  await expect(device).toContainText("Protected. The browser won't clear it by itself.");
  await expect(protect).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Chat models" }).getByRole("button", { name: "Open", exact: true })).toBeEnabled();
});

test("a returning user sees their chat home instead of onboarding", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.goto(`${devUrl}/`);

  const open = page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first();
  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute("href", "/app");
  await page.goto(`${devUrl}/app?fixture=1`);

  const logo = page.getByRole("link", { name: "Drowse home", exact: true });
  await expect(logo).toHaveAttribute("href", "/");
  await logo.click();
  await expect(page).toHaveURL(`${devUrl}/`);
  await expect(page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first()).toBeVisible();
  await page.goto(`${devUrl}/app?fixture=1`);

  await continueFromChatHome(page);
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "This device is ready" })).toHaveCount(0);
});

test("a stale workbench module reloads once and preserves the installed model", async ({ page }) => {
  let failedImports = 0;
  await page.route("**/src/App.svelte*", async (route) => {
    if (failedImports === 0) {
      failedImports += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await openFixtureWorkbench(page);

  expect(failedImports).toBe(1);
  await expect(page).toHaveURL(`${devUrl}/app?fixture=1&reopen=1`);
  await expect(page.locator(".shell")).toBeVisible();
  expect(await fixtureInstallIds(page)).toContain("qwen3-1.7b-fixture");
  // The recovery marker is gone from the entry the workbench counts as its own, so a room's Back
  // stays in the workbench.
  await selectRoom(page, "Lens");
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Workbench");
  await page.goForward();
  await expect(page.locator("main h1")).toHaveText("Lens");
  await expect(page.getByRole("heading", { name: "Your chats", exact: true })).toHaveCount(0);
});

test("a stale hosted bootstrap module reloads once instead of leaving a broken page", async ({ page }) => {
  let failedImports = 0;
  await page.route("**/src/hosted/runtime/workerFixtureRuntime.ts*", async (route) => {
    if (failedImports === 0) {
      failedImports += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.goto(`${devUrl}/app?fixture=1`);

  expect(failedImports).toBe(1);
  await expect(page).toHaveURL(`${devUrl}/app?fixture=1`);
});

test("persistent missing workbench assets stop after one automatic reload and allow manual recovery", async ({ page }) => {
  let failedImports = 0;
  let missing = true;
  await page.route("**/src/App.svelte*", async (route) => {
    if (!missing) return route.continue();
    failedImports += 1;
    await route.abort("failed");
  });

  await page.goto(`${devUrl}/app?fixture=1`);
  await downloadButton(page).click();

  await expect(page.getByText(
    "Some app files could not load. This can happen after an update or a connection problem. Reload Drowse to refresh its app files.",
  )).toBeVisible();
  await expect(page.getByRole("button", { name: "Load the page again", exact: true })).toBeVisible();
  expect(failedImports).toBe(2);
  await page.waitForTimeout(750);
  expect(failedImports).toBe(2);

  missing = false;
  await page.getByRole("button", { name: "Load the page again", exact: true }).click();
  await expect(page.locator(".shell")).toBeVisible();
  expect(failedImports).toBe(2);
  expect(await fixtureInstallIds(page)).toContain("qwen3-1.7b-fixture");
  expect(new URL(page.url()).searchParams.has("app-recovery")).toBe(false);
});

test("hosted navigation is cross-origin isolated", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
});

test("unknown paths render the hosted 404", async ({ page }) => {
  await page.goto("/outside-the-workbench");

  await expect(page).toHaveTitle("Page not found · Drowse");
  await expect(
    page.getByRole("region", { name: "Page not found", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Page not found", exact: true }).getByRole("link", { name: "Open drowse", exact: true })).toHaveAttribute(
    "href",
    "/app",
  );
});

test("landing and onboarding fit a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await expect(page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first()).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);

  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(page.getByRole("heading", { name: "Qwen3 1.7B fixture", level: 1 })).toBeVisible();
  await expect(downloadButton(page)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test("the homepage opens on the sea alone, with no notice over it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service workers unavailable");
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(1_500);
  await expect(page.locator(".pwa-notice")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "See inside your model." })).not.toBeInViewport();
});

test("the offline notice stays inside a phone's window and gives the focus back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/credits");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const notice = page.getByRole("status").filter({ hasText: "Drowse is ready offline." });
  await expect(notice).toBeVisible({ timeout: 15_000 });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(async () => {
      const box = await notice.boundingBox();
      return box !== null && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844;
    }).toBe(true);
  }
  const way = page.getByRole("banner").getByRole("link", { name: "Open drowse", exact: true });
  await way.focus();
  await notice.getByRole("button", { name: "Dismiss" }).focus();
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  await expect(way).toBeFocused();
});

test("a controlled offline launch resumes PWA update monitoring after reconnect", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service workers unavailable");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await page.addInitScript(() => {
    const root = globalThis as typeof globalThis & {
      __drowsePwaReconnect?: { online: boolean; registrations: number };
    };
    const state = { online: false, registrations: 0 };
    root.__drowsePwaReconnect = state;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => state.online,
    });
    const serviceWorkers = navigator.serviceWorker;
    const register = serviceWorkers.register.bind(serviceWorkers);
    Object.defineProperty(serviceWorkers, "register", {
      configurable: true,
      value: (...args: Parameters<ServiceWorkerContainer["register"]>) => {
        state.registrations += 1;
        return register(...args);
      },
    });
  });
  await page.reload();

  const notice = page.getByRole("status").filter({ hasText: "Drowse is ready offline." });
  await expect(notice).toBeVisible();
  expect(await page.evaluate(() => {
    const root = globalThis as typeof globalThis & {
      __drowsePwaReconnect?: { online: boolean; registrations: number };
    };
    return root.__drowsePwaReconnect?.registrations;
  })).toBe(0);

  await page.evaluate(() => {
    const root = globalThis as typeof globalThis & {
      __drowsePwaReconnect?: { online: boolean; registrations: number };
    };
    const state = root.__drowsePwaReconnect;
    if (!state) throw new Error("Missing PWA reconnect fixture");
    state.online = true;
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
  });
  await expect.poll(
    () => page.evaluate(() => {
      const root = globalThis as typeof globalThis & {
        __drowsePwaReconnect?: { online: boolean; registrations: number };
      };
      return root.__drowsePwaReconnect?.registrations;
    }),
  ).toBe(1);
});

test("fixture installs, opens the shared workbench, stops, and generates", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openFixtureWorkbench(page);

  const composer = page.getByRole("textbox", { name: /^Compose as / });
  const submit = sendButton(page);
  const stop = page.locator(".chat").getByRole("button", { name: /^Stop$/i, includeHidden: true });
  await (await instrument(page, "Sampling")).getByRole("button", { name: "Sampling settings" }).click();
  const samplingDrawer = page.getByRole("dialog", { name: "Sampling settings" });
  await expect(samplingDrawer.getByText(
    "Set how the model samples tokens and what it saves.",
    { exact: true },
  )).toHaveCount(0);
  await expect(samplingDrawer.getByText(
    "Limit the token choices and change how repetition is scored.",
    { exact: true },
  )).toHaveCount(0);
  const alternatives = page.getByRole("spinbutton", {
    name: "Alternatives per token",
  });
  await expect(alternatives).toBeEnabled();
  await expect(alternatives).toHaveAttribute("max", String(Number.MAX_SAFE_INTEGER));
  await expect(alternatives).toHaveValue("8");
  await page.keyboard.press("Escape");
  await openWorkspace(page, "Conversation");

  await setFixtureTokenDelay(page, 2_000);
  await composer.fill("Stop this response early");
  await submit.click();
  await expect(stop).toBeEnabled();
  await stop.dispatchEvent("click");
  await waitForReply(page);
  await expect(page.locator(".msg .dw-said").last()).not.toHaveText(fixtureResponse);

  await setFixtureTokenDelay(page, 35);
  await composer.fill("Finish this response");
  await submit.click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await waitForReply(page);
  const storage = await fixtureStorageSnapshot(page);
  expect(storage.install).toMatchObject({
    id: "qwen3-1.7b-fixture",
    kind: "model",
    objectHashes: expect.arrayContaining([...fixtureModelHashes]),
  });
  expect(storage.installs.map((install) => install.id).sort()).toEqual([
    "fixture-jlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);
  expect(storage.sizes).toEqual({
    [fixtureHashes[0]]: 45,
    [fixtureHashes[1]]: 53,
    [fixtureHashes[2]]: 57,
    [fixtureHashes[3]]: 54,
  });
  expect(pageErrors).toEqual([]);
});

test("bottom conversation action clears the active path without deleting its branches", async ({ page }) => {
  await openFixtureWorkbench(page);

  const composer = page.getByRole("textbox", { name: /^Compose as / });
  await composer.fill("Keep this branch available");
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  const clear = page.getByRole("button", { name: "Clear conversation" });
  await expect(clear).toHaveClass(/clear-conversation/);
  const [clearBox, headerBox] = await Promise.all([
    clear.boundingBox(),
    page.locator("header.dw-top").boundingBox(),
  ]);
  expect(clearBox).not.toBeNull();
  expect(headerBox).not.toBeNull();
  expect(clearBox!.y).toBeGreaterThan(headerBox!.y + headerBox!.height);
  await clear.click();
  const confirm = page.getByRole("button", { name: "Confirm clear conversation" });
  await expect(confirm).toBeVisible();
  await confirm.click();

  const empty = page.getByRole("region", { name: "Try an experiment" });
  await expect(empty.getByRole("heading", { name: "What changes a reply?" })).toBeVisible();
  await expect(empty.getByText("Write a message below or open a comparison.")).toBeVisible();
  await expect(page.locator(".empty-mark, .starter-prompts")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear conversation" })).toHaveCount(0);

  await openWorkspace(page, "Branches");
  await loomPage(page).getByRole("button", { name: "See all of it (0)", exact: true }).click();
  await expect(passages(page).filter({ hasText: "Keep this branch available" })).toBeVisible();
});

test("first run includes the R lens and SAE while additional model tools remain manageable", async ({ page }) => {
  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(downloadButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Qwen3 1.7B fixture", level: 1 })).toBeVisible();
  await expect(downloadButton(page)).toContainText("209 B");
  const row = await modelRow(page);
  await expect(row.getByRole("link", { name: "Source", exact: true })).toHaveAttribute("href", "https://huggingface.co/Qwen/Qwen3-1.7B");
  await expect(row.getByRole("link", { name: "Apache-2.0 license" })).toHaveAttribute(
    "href",
    /^https:\/\/huggingface\.co\/a9lim\/drowse-web-fixture\/blob\/[0-9a-f]{40}\/LICENSE\.model$/,
  );
  // The R lens and the SAE come with it; a second lens pack can be asked for.
  const tools = row.locator(".tool");
  const included = tools.filter({ hasNot: page.getByRole("switch") });
  await expect(included).toHaveCount(2);
  await expect(included.filter({ hasText: "What each layer would have said" })).toHaveCount(1);
  await expect(included.filter({ hasText: "Learned features to read and steer by" })).toHaveCount(1);
  await expect(row.getByRole("switch")).toHaveCount(1);
  await expect(row.getByRole("switch")).not.toBeChecked();

  await row.getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.locator(".shell")).toBeVisible();
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);

  const drawer = await openModelAndStorage(page);
  const optionalSection = drawer.locator("section.panel", {
    hasText: "Included files and additions",
  });
  const jlensOption = optionalSection.locator('li[data-pack-id="fixture-jlens"]');
  await expect(jlensOption.getByText("Ready", { exact: true })).toBeVisible();
  await expect(jlensOption.getByRole("button")).toHaveCount(0);

  const saeOption = optionalSection.locator('li[data-pack-id="fixture-sae"]');
  await expect(saeOption.getByRole("button", { name: "Download" })).toHaveCount(0);
  await expect(saeOption.getByText("Ready", { exact: true })).toBeVisible();
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);

  const rLensOption = optionalSection.locator('li[data-pack-id="fixture-rlens"]');
  const downloadRLens = rLensOption.getByRole("button", { name: "Download" });
  await expect(downloadRLens).toBeEnabled();
  await downloadRLens.click();
  await expect(rLensOption.getByText("Ready", { exact: true })).toBeVisible();
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-rlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);

  const installedSae = downloadedPackRow(drawer, "fixture-sae");
  await attemptPackDeletion(installedSae);
  await expect(page).toHaveURL(`${devUrl}/app?fixture=1&choose=1`);
  await expect(page.getByRole("heading", { name: "Qwen3 1.7B fixture", level: 1 })).toBeVisible();
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-rlens",
    "qwen3-1.7b-fixture",
  ]);

  // The model's page asks for what is missing, and fetching it opens the app.
  await expect(page.getByText("Part of it is already on this device.")).toBeVisible();
  const rest = page.getByRole("button", { name: /Go on with the download/ });
  await expect(rest).toContainText("54 B to go");
  await rest.click();
  await expect(page.locator(".shell")).toBeVisible();
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-rlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);
});

/** Opens a reply token and checks the Token view read it through the installed lens and SAE:
 *  its anatomy (each layer's reading, the token by depth) and the fixture's features, with no
 *  error. Watched words show in the Inspector and on the token rows, as natively. */
async function expectTokenReadings(page: Page, text: string): Promise<void> {
  const token = await inspectToken(page, text);
  const layers = token.getByRole("region", { name: "Layer by layer", exact: true });
  await expect(layers).toContainText("L0");
  await expect(layers).toContainText("L1");
  await expect(token.getByRole("region", { name: "By depth", exact: true })).toBeVisible();
  const features = token.getByRole("region", { name: "Features", exact: true });
  const rows = features.getByRole("listitem");
  await expect(rows.filter({ hasText: "f7" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "f12" })).toHaveCount(1);
  await expect(rows.first()).toContainText(/fixture feature|local behavior/);
  await expect(token.getByRole("alert")).toHaveCount(0);
}

test("installed lens and SAE packs are usable without preparation errors", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openFixtureWorkbench(page);
  // Artifacts: the installed packs are in use, and the hosted build offers no fitting or training.
  await selectRoom(page, "Artifacts");
  const sections = page.getByRole("navigation", { name: "Artifacts sections", exact: true });
  // The Lenses section is drowse's 2x2 (S and R at out and mid) without the local fit. Units comes
  // first: the fixture model has unit sites.
  await artifactsSection(page, "Lenses").click();
  const lenses = page.getByRole("region", { name: "Lenses", exact: true });
  await expect(lenses).toContainText("R in use");
  await expect(lenses.getByRole("button", { name: /^fixture-jlens 64 documents/ })).toHaveAttribute("aria-pressed", "true");
  await expect(lenses.getByRole("region", { name: "The four lenses", exact: true }).getByRole("img", { name: "Holds L0–L1", exact: true })).toBeVisible();
  await expect(lenses.getByText("No compatible S lens pack is published for this model.", { exact: true })).toBeVisible();
  await expect(lenses.getByRole("button", { name: /^(confirm )?fit\b/i })).toHaveCount(0);
  await expect(lenses).not.toContainText(/Fit locally|Lens fit progress/);
  await artifactsSection(page, "SAEs").click();
  const saes = page.getByRole("region", { name: "SAE", exact: true });
  await expect(saes.getByRole("button", { name: "Compatible data pack" })).toContainText("fixture-sae");
  await expect(saes.getByRole("button", { name: "In use", exact: true })).toBeDisabled();
  await expect(saes.getByRole("button", { name: /^(confirm )?train\b/i })).toHaveCount(0);
  await expect(sections.getByRole("button", { name: "Build", exact: true })).toHaveCount(0);

  // The Inspector's instruments: readouts switch, and a watched word and feature are listed.
  await selectRoom(page, "Workbench");
  const lens = await instrument(page, "Lens");
  const readout = lens.getByRole("switch", { name: "Lens readout", exact: true });
  await expect(readout).toBeChecked();
  await readout.click();
  await expect(readout).not.toBeChecked();
  await readout.click();
  await expect(readout).toBeChecked();
  await lens.getByRole("textbox", { name: "A word", exact: true }).fill("fixture");
  await lens.getByRole("button", { name: "Watch", exact: true }).click();
  const features = await instrument(page, "Features");
  await expect(features.getByRole("switch", { name: "Feature readout", exact: true })).toBeChecked();
  await features.getByRole("textbox", { name: "A feature number", exact: true }).fill("7");
  await features.getByRole("button", { name: "Watch", exact: true }).click();

  await sendMessage(page, "Measure installed instruments");
  await expect(lens.getByRole("list", { name: "Lens probe tokens" })).toBeVisible();
  await expectTokenReadings(page, "deterministic");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reroll assistant message" }).click();
  await waitForReply(page);
  // Both assistant branches carry the watched word's and feature's readings on every token row.
  await expect.poll(async () => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === "Measure installed instruments",
    );
    if (!user) return [];
    return (stores.loomTree.children_of.get(user.id) ?? []).map((id: string) => {
      const node = stores.loomTree.nodes.get(id);
      const rows: { measurements?: { scores?: Record<string, number> } }[] = node?.tokens ?? [];
      const keys = rows.map((row) => Object.keys(row.measurements?.scores ?? {}));
      return {
        role: node?.role,
        rows: rows.length > 0,
        lens: rows.length > 0 && keys.every((names) => names.some((name) => /^(jlens|R)\/fixture$/.test(name))),
        sae: rows.length > 0 && keys.every((names) => names.some((name) => /^sae\/7$/.test(name))),
      };
    });
  }, toastModuleUrl)).toEqual([
    { role: "assistant", rows: true, lens: true, sae: true },
    { role: "assistant", rows: true, lens: true, sae: true },
  ]);
  // The rerolled reply's token reads through both packs too.
  await expectTokenReadings(page, "deterministic");
  await expect(page.getByText(/Fake runtime method .* is not implemented/)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("template deletion names the saved template and asks first", async ({ page }) => {
  await openFixtureWorkbench(page);
  // The template lab needs fitting, which the worker fixture does not advertise.
  await page.evaluate(async (url) => {
    (await import(url)).getRuntimeCapabilities().operations.fitting = { available: true, reasons: [] };
  }, sourceUrl("lib/runtime/registry.ts"));
  await page.evaluate(async (url) => {
    const { apiTemplates } = await import(url);
    await apiTemplates.create({
      namespace: "local", name: "weekday", slot: "[DAY]", values: ["Monday", "Tuesday"],
      contexts: [{ turns: [{ role: "user", content: "What day is it?" }], assistant: "Today is [DAY]." }],
    });
  }, servicesUrl);
  await selectRoom(page, "Artifacts");
  await artifactsSection(page, "Templates").click();
  const lab = page.getByRole("region", { name: "Template lab", exact: true });
  const row = lab.getByRole("listitem").filter({ hasText: "local/weekday" });
  const remove = row.getByRole("button", { name: "Delete template local/weekday", exact: true });
  const confirm = row.getByRole("button", { name: "Delete template", exact: true });

  // The first press only asks; Cancel keeps the template.
  await remove.click();
  await expect(row.getByText("Delete for good?", { exact: true })).toBeVisible();
  await expect(confirm).toBeVisible();
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(remove).toBeVisible();
  expect(await page.evaluate(async (url) => {
    const { apiTemplates } = await import(url);
    return (await apiTemplates.list()).templates.map((t: { namespace: string; name: string }) => `${t.namespace}/${t.name}`);
  }, servicesUrl)).toEqual(["local/weekday"]);

  // Confirming deletes it from the list and the store.
  await remove.click();
  await confirm.click();
  await expect(row).toHaveCount(0);
  await expect.poll(async () => page.evaluate(async (url) => {
    const { apiTemplates } = await import(url);
    return (await apiTemplates.list()).templates.length;
  }, servicesUrl)).toBe(0);
});

test("models without an SAE say that no SAE is available", async ({ page }) => {
  await page.goto(`${devUrl}/app?fixture=1&fixtureSae=0`);
  const row = await modelRow(page);
  await expect(row.locator(".tool").filter({ hasText: "What each layer would have said" }).first()).toBeVisible();
  await expect(row.locator(".tool").filter({ hasText: "Learned features" })).toHaveCount(0);
  await row.getByRole("button", { name: "Download", exact: true }).click();
  await arrived(page);
  const features = await instrument(page, "Features");
  await expect(features).toContainText("no SAE");
  await expect(features.getByRole("button", { name: "Choose an SAE", exact: true })).toBeVisible();
  await sendMessage(page, "Inspect without an SAE");
  await inspectToken(page, "deterministic");
  await page.keyboard.press("Escape");
  // (The token's panel gives way to the reply's, each with this button.)
  await expect(features.getByRole("button", { name: "Choose an SAE", exact: true })).toHaveCount(1);
  await features.getByRole("button", { name: "Choose an SAE", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("Artifacts");
  await expect(artifactsSection(page, "SAEs")).toHaveAttribute("aria-current", "page");
});

test("changing models closes the runtime and opens installed model choices", async ({ page }) => {
  await openFixtureWorkbench(page);
  await selectRoom(page, "Model");
  const modelControls = page.getByRole("region", { name: "Model controls", exact: true });
  await expect(modelControls).toBeVisible();
  await modelControls.getByRole("button", { name: "Change model", exact: true }).click();
  await expect.poll(() => page.url()).toBe(`${devUrl}/app?fixture=1&choose=1`);
  await expect(page.getByRole("heading", { name: "Models", exact: true })).toBeVisible();
  const installed = page.getByRole("list", { name: "Chat models" }).getByRole("listitem").filter({ hasText: "Qwen3 1.7B fixture" });
  await expect(installed.getByRole("button", { name: "Open", exact: true })).toBeEnabled();
  await expect(installed.getByRole("button", { name: "Open", exact: true })).toBeVisible();
});

test("installed standard and R-lens packs swap live without fitting", async ({ page }) => {
  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(downloadButton(page)).toBeVisible();
  const row = await modelRow(page), rLensChoice = row.getByRole("switch", { name: "Download layers with it", exact: true });
  await expect(rLensChoice).not.toBeChecked();
  await rLensChoice.click();
  await expect(rLensChoice).toBeChecked();
  await row.getByRole("button", { name: "Download", exact: true }).click();
  await arrived(page);
  await expect.poll(() => fixtureInstallIds(page)).toEqual([
    "fixture-jlens",
    "fixture-rlens",
    "fixture-sae",
    "qwen3-1.7b-fixture",
  ]);
  await selectRoom(page, "Artifacts");
  await artifactsSection(page, "Lenses").click();
  // The R column's Sources: the pack in use is pressed; choosing another swaps it live.
  const lenses = page.getByRole("region", { name: "Lenses", exact: true });
  const standard = lenses.getByRole("button", { name: /^fixture-jlens 64 documents/ });
  const rLens = lenses.getByRole("button", { name: /^fixture-rlens 64 documents/ });
  await expect(standard).toHaveAttribute("aria-pressed", "true");
  await rLens.click();
  await expect(rLens).toHaveAttribute("aria-pressed", "true");
  await expect(standard).toHaveAttribute("aria-pressed", "false");
  await expect(lenses.getByRole("region", { name: "The four lenses", exact: true })).toContainText(/fixture-rlens\s*64 documents out/);
  await expect(lenses.getByRole("button", { name: /^(confirm )?fit\b/i })).toHaveCount(0);

  await selectRoom(page, "Workbench");
  await sendMessage(page, "Use the active R-lens");
  const token = await inspectToken(page, "deterministic");
  await expect(token.getByRole("region", { name: "Layer by layer", exact: true })).toBeVisible();
});

test("token replay routes the exact token request and exposes a recoverable failure", async ({ page }) => {
  await installFixtureRpcProbe(page);
  await openFixtureWorkbench(page);
  // The fixture model has unit sites, so a token's lens side replays as its anatomy.
  await sendMessage(page, "Create a replayable token");
  await page.evaluate(() => {
    const state = (globalThis as typeof globalThis & {
      __drowseFixtureRpc: { requests: FixtureTokenReadoutRequest[]; failNextFamily: "lens" | "sae" | "anatomy" | null };
    }).__drowseFixtureRpc;
    state.requests = [];
    state.failNextFamily = "anatomy";
  });
  const expected = await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    const turn = [...stores.chatLog.turns].reverse().find(
      (candidate: { role: string; nodeId?: string | null; tokens?: unknown[] }) =>
        candidate.role === "assistant" && candidate.nodeId && (candidate.tokens?.length ?? 0) > 0,
    );
    const token = turn?.tokens?.[0] as { rawIndex?: number | null } | undefined;
    if (!turn?.nodeId || token?.rawIndex == null) throw new Error("Fixture assistant token is missing its replay identity");
    return { nodeId: turn.nodeId, rawIndex: token.rawIndex };
  }, toastModuleUrl);
  const token = await inspectToken(page, "This");
  const anatomyRequests = () => page.evaluate(() =>
    (globalThis as typeof globalThis & { __drowseFixtureRpc: { requests: FixtureTokenReadoutRequest[] } })
      .__drowseFixtureRpc.requests.filter(request => request.method === "tokenAnatomy"),
  );
  await expect.poll(async () => (await anatomyRequests()).length).toBeGreaterThan(0);
  const request = (await anatomyRequests())[0];
  expect(request.service).toBe("instruments");
  expect(request.args.slice(0, 2)).toEqual([expected.nodeId, expected.rawIndex]);
  await expect(token.getByRole("region", { name: "Anatomy", exact: true }).getByRole("alert"))
    .toHaveText("Fixture token replay failed. Reopen the model and try again.");
  // The failure is recoverable: the next token replays normally.
  await token.getByRole("button", { name: "Next token", exact: true }).click();
  await expect(token.getByRole("heading", { name: "is" })).toBeVisible();
  await expect(token.getByRole("region", { name: "Layer by layer", exact: true })).toBeVisible();
  await expect(token.getByRole("region", { name: "Anatomy", exact: true })).toHaveCount(0);
});

test("optional SAE packs cannot be deleted while steering or readings use them", async ({ page }) => {
  await openFixtureWorkbench(page);
  const features = await instrument(page, "Features");
  await features.getByRole("textbox", { name: "A feature number", exact: true }).fill("7");
  await features.getByRole("button", { name: "Watch", exact: true }).click();
  await page.evaluate(async (moduleUrl) => (await import(moduleUrl)).applyRecipe("0.3 sae/7"), toastModuleUrl);
  const drawer = await openModelAndStorage(page);
  await expect(downloadedPackRow(drawer, "fixture-jlens")).toHaveCount(0);
  const saeRow = downloadedPackRow(drawer, "fixture-sae");
  await attemptPackDeletion(saeRow);
  await expect(drawer.getByRole("alert")).toContainText("sae/7");
  await expect(saeRow).toBeVisible();
});

test("optional SAE packs cannot be deleted while a condition depends on them", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.evaluate(async (moduleUrl) => {
    (await import(moduleUrl)).applyRecipe("0.5 fixture/calm.focused@when:sae/7>0.1");
  }, toastModuleUrl);
  const drawer = await openModelAndStorage(page);
  const saeRow = downloadedPackRow(drawer, "fixture-sae");
  await attemptPackDeletion(saeRow);
  await expect(drawer.getByRole("alert")).toContainText(/SAE/);
  await expect(saeRow).toBeVisible();
});

test("geometry measurements populate and completed timing stays frozen", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openFixtureWorkbench(page);
  await page.evaluate(async (moduleUrl) => (await import(moduleUrl)).attachProbe("fixture/calm.focused"), toastModuleUrl);
  const probes = await instrument(page, "Concept probes");
  await expect(probes).toContainText("calm.focused");
  await sendMessage(page, "Measure geometry");
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    const reply = [...stores.loomTree.nodes.values()].find((node: { role: string; tokens?: unknown[] | null }) =>
      node.role === "assistant" && (node.tokens?.length ?? 0) > 0) as { tokens: Array<{ measurements?: { instruments?: Record<string, unknown> } }> } | undefined;
    return Object.keys(reply?.tokens[0]?.measurements?.instruments ?? {}).sort();
  }, toastModuleUrl)).toContain("geometry");
  const status = page.getByLabel("Generation status", { exact: true });
  // The footer also reports the autosave; let it land before reading the frozen timing.
  await expect(status).toContainText("Saved");
  await settle(page);
  const settledStatus = await status.locator(".morph-source").allTextContents();
  await page.waitForTimeout(750);
  expect(await status.locator(".morph-source").allTextContents()).toEqual(settledStatus);
  expect(pageErrors).toEqual([]);
});

test("comparison controls appear only when usable and auto-compare completes", async ({ page }) => {
  const pageErrors: string[] = [];
  const lifecycleWarnings: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "warning" && message.text().includes("[svelte]")) lifecycleWarnings.push(message.text());
  });
  await openFixtureWorkbench(page);
  const colors = page.getByRole("button", { name: "Colors", exact: true });
  await colors.click();
  await expect(colors).toHaveAttribute("aria-expanded", "true");
  const colorPicker = page.getByRole("button", { name: /^Color generated words by/ });
  await colorPicker.click();
  await expect(page.getByRole("option", { name: "No color", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Token surprisal", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Compare two colors", exact: true })).toHaveCount(0);

  await page.evaluate(async (moduleUrl) => (await import(moduleUrl)).attachProbe("fixture/calm.focused"), toastModuleUrl);
  await sendMessage(page, "Create colors to compare");
  const colorComparison = page.getByRole("button", { name: "Compare two colors", exact: true });
  await expect(colorComparison).toBeVisible();
  await colorComparison.click();
  const second = page.getByRole("button", { name: /^Second word color/ });
  await second.click();
  await page.getByRole("option", { name: "calm.focused", exact: true }).click();
  await expect(second).toContainText("calm.focused");

  const autoCompare = page.getByRole("switch", { name: "Compare replies" });
  await autoCompare.click();
  await expect(autoCompare).toBeChecked();
  await composer(page).fill("Compare this response");
  await sendButton(page).click();
  const shadow = page.locator(".chat .msg.shadow");
  await expect(shadow.locator(".dw-said").last()).toHaveText(fixtureResponse);
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return { active: stores.genStatus.active, processing: stores.abState.processingAb, pendingTurn: stores.abState.pendingTurnIdx };
  }, toastModuleUrl)).toEqual({ active: false, processing: false, pendingTurn: null });
  expect(pageErrors).toEqual([]);
  expect(lifecycleWarnings).toEqual([]);
});

test("fixture survives repeated generation, stop, and reload cycles", async ({ page }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openFixtureWorkbench(page);

  const runGeneration = async (prompt: string, stopEarly: boolean) => {
    await setFixtureTokenDelay(page, stopEarly ? 2_000 : 35);
    const composer = page.getByRole("textbox", { name: /^Compose as / });
    const stop = page.locator(".chat").getByRole("button", { name: /^Stop$/i, includeHidden: true });
    const responses = page.locator(".msg:not(.user) .dw-said");
    const previousResponses = await responses.count();
    const response = responses.last();
    await composer.fill(prompt);
    if (stopEarly) await page.evaluate(previousResponses => {
      const observer = new MutationObserver(() => {
        const responses = document.querySelectorAll(".msg:not(.user) .dw-said");
        const stop = document.querySelector<HTMLButtonElement>(".chat button.stop:not([inert])");
        if (responses.length === previousResponses + 1 && responses[responses.length - 1].textContent?.includes("This") && stop && !stop.disabled) {
          observer.disconnect();
          stop.click();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    }, previousResponses);
    await sendButton(page).click();
    await expect(responses).toHaveCount(previousResponses + 1);
    if (stopEarly) {
      await expect(response).toContainText("This");
      await expect(response).not.toHaveText(fixtureResponse);
    } else {
      await expect(response).toContainText(fixtureResponse);
    }
    await waitForReply(page);
    await expect.poll(() => page.evaluate(async (moduleUrl) => {
      const stores = await import(moduleUrl);
      return {
        active: stores.genStatus.active,
        queued: stores.pendingActions.queue.length,
      };
    }, toastModuleUrl)).toEqual({ active: false, queued: 0 });
  };

  for (let index = 0; index < 20; index += 1) {
    await runGeneration(`Lifecycle generation ${index}`, index % 4 === 0);
  }
  for (let index = 0; index < 6; index += 1) {
    const replies = page.locator(".msg:not(.user) .dw-said");
    const kept = await replies.count();
    await openInstalledFixtureWorkbench(page);
    await expect(replies).toHaveCount(kept);
    await runGeneration(`Reload generation ${index}`, false);
  }

  const storage = await fixtureStorageSnapshot(page);
  expect(storage.names).toEqual(fixtureHashes.map((hash) => `${hash}.data`).sort());
  expect(pageErrors).toEqual([]);
});

test("reload during generation restores the stable user turn without a partial assistant", async ({ page }) => {
  await openFixtureWorkbench(page);
  await setFixtureTokenDelay(page, 2_000);
  const prompt = "Persist before interrupted decode";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.getByRole("button", { name: /^Stop$/i })).toBeEnabled();
  await expect(page.locator(".msg .dw-said").last()).toContainText("This");
  await expect(page.locator(".msg .dw-said").last()).not.toHaveText(fixtureResponse);

  await openInstalledFixtureWorkbench(page);
  const log = page.locator(".chat .log");
  await expect(log.getByText(prompt, { exact: true })).toBeVisible();
  // Only the stable user turn comes back: no assistant turn in the log or the Loom tree.
  await expect(log.locator(".dw-turn.msg")).toHaveCount(1);
  await expect(log.locator(".dw-turn.msg.user")).toHaveCount(1);
  await expect(log.locator(".dw-said")).toHaveCount(0);
  const restoredRoles = async () => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return [...stores.loomTree.nodes.values()]
      .map((node: { role: string }) => node.role)
      .filter((role: string) => role !== "system");
  }, toastModuleUrl);
  expect(await restoredRoles()).toEqual(["user"]);

  await page.getByRole("textbox", { name: /^Compose as / }).fill("Continue after recovery");
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  // 6.0 appends authored text to a trailing same-role message, so the restored user turn grows
  // and the one reply follows it.
  await expect(log.locator(".dw-turn.msg")).toHaveCount(2);
  await expect(log.locator(".dw-turn.msg.user")).toContainText(`${prompt}Continue after recovery`);
  await expect(log.locator(".dw-said")).toHaveCount(1);
  await expect.poll(restoredRoles).toEqual(["user", "assistant"]);
});

test("reroll creates an assistant sibling under the original user turn", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Create a reroll branch";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  await page.getByRole("button", { name: "Reroll assistant message" }).click();
  await expect(page.getByRole("button", { name: /^Stop$/i })).toBeEnabled();
  await waitForReply(page);

  const branch = await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    const nodes = [...stores.loomTree.nodes.values()];
    const user = nodes.find((node: { text: string }) => node.text === "Create a reroll branch");
    if (!user) throw new Error("Reroll fixture user node is missing");
    const children = stores.loomTree.children_of.get(user.id) ?? [];
    return {
      childIds: [...children],
      childParents: children.map((id: string) => stores.loomTree.nodes.get(id)?.parent_id),
      childRoles: children.map((id: string) => stores.loomTree.nodes.get(id)?.role),
    };
  }, toastModuleUrl);
  expect(branch.childIds).toHaveLength(2);
  expect(new Set(branch.childParents).size).toBe(1);
  expect(branch.childRoles).toEqual(["assistant", "assistant"]);

  await openWorkspace(page, "Branches");
  // The two replies are word for word alike, so the map draws them as one passage that says so.
  await expect(passages(page)).toHaveCount(2);
  const asked = passages(page).filter({ hasText: prompt });
  const answered = passages(page).filter({ hasText: fixtureResponse });
  await expect(answered).toContainText("×2");
  await expect(loomPage(page).getByRole("group", { name: "Loom views" }).getByRole("button", { name: /^Options/ })).toContainText("2");
  const [askedBox, answeredBox] = [await asked.boundingBox(), await answered.boundingBox()];
  expect(askedBox!.x + askedBox!.width).toBeLessThan(answeredBox!.x);

  const width = async () => (await answered.boundingBox())!.width;
  const initialWidth = await width();
  await loomPage(page).getByRole("button", { name: "Nearer (+)", exact: true }).click();
  await expect.poll(width).toBeGreaterThan(initialWidth);
  await loomPage(page).getByRole("button", { name: "See all of it (0)", exact: true }).click();

  await (await passageMenu(page, asked)).getByRole("menuitem", { name: "Fold what follows", exact: true }).click();
  await expect(passages(page)).toHaveCount(1);
  await (await passageMenu(page, asked)).getByRole("menuitem", { name: "Unfold what follows", exact: true }).click();
  await expect(passages(page)).toHaveCount(2);

  await loomPage(page).getByRole("button", { name: "Compare 2", exact: true }).click();
  const comparison = page.getByRole("dialog", { name: "Compare branches" });
  await expect(comparison).toBeVisible();
  await expect(comparison.getByRole("columnheader", { name: /Top token kept/ })).toBeVisible();
  await expect(comparison.getByRole("alert")).toHaveCount(0);
});

test("a saved token alternative creates an exact sibling loom branch", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Fork this response from one token";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();

  const response = page.locator(".msg .dw-said").last();
  await expect(response).toContainText(fixtureResponse);
  await waitForReply(page);
  const drilldown = await inspectToken(page, "This");
  const startBranch = drilldown.getByRole("list", { name: "Alternatives at this position" })
    .getByRole("button", { name: /^Branch with / }).first();
  await expect(startBranch).toBeEnabled();

  const source = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!user) throw new Error("Token-fork fixture user node is missing");
    const sourceId = (stores.loomTree.children_of.get(user.id) ?? [])[0];
    const sourceNode = stores.loomTree.nodes.get(sourceId);
    return {
      parentId: user.id,
      sourceId,
      sourceFirstToken: sourceNode?.raw_token_ids?.[0],
    };
  }, { moduleUrl: toastModuleUrl, prompt });

  await startBranch.click();
  await expect(page.locator(".msg .dw-said").last()).toContainText("Alternative-0 ");
  await waitForReply(page);

  const fork = await page.evaluate(async ({ moduleUrl, parentId, sourceId }) => {
    const stores = await import(moduleUrl);
    const siblings = stores.loomTree.children_of.get(parentId) ?? [];
    const forkId = siblings.find((id: string) => id !== sourceId);
    const node = forkId ? stores.loomTree.nodes.get(forkId) : null;
    return {
      activeId: stores.loomTree.active_node_id,
      siblingIds: [...siblings],
      forkId: forkId ?? null,
      forkParentId: node?.parent_id ?? null,
      forkFirstToken: node?.raw_token_ids?.[0] ?? null,
      forkText: node?.text ?? null,
    };
  }, { moduleUrl: toastModuleUrl, parentId: source.parentId, sourceId: source.sourceId });

  expect(fork.siblingIds).toHaveLength(2);
  expect(fork.forkParentId).toBe(source.parentId);
  expect(fork.activeId).toBe(fork.forkId);
  expect(fork.forkFirstToken).not.toBe(source.sourceFirstToken);
  expect(fork.forkText).toMatch(/^Alternative-0 /);

  await openWorkspace(page, "Branches");
  await expect(passages(page)).toHaveCount(3);
});

test("typed text replaces a token in a new sibling loom branch", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Replace this response token with authored text";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();

  const response = page.locator(".msg .dw-said").last();
  await expect(response).toContainText(fixtureResponse);
  await waitForReply(page);
  const drilldown = await inspectToken(page, "This");
  const act = drilldown.getByRole("region", { name: "Act on this token", exact: true });
  await act.getByRole("button", { name: "Branch here", exact: true }).click();
  const replacement = act.getByRole("textbox", { name: "Branch with", exact: true });
  await expect(replacement).toBeFocused();
  await replacement.fill("Authored ");
  await act.getByRole("button", { name: "Branch", exact: true }).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText("Authored ");
  await waitForReply(page);
  const siblings = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    return user ? (stores.loomTree.children_of.get(user.id) ?? []).length : 0;
  }, { moduleUrl: toastModuleUrl, prompt });
  expect(siblings).toBe(2);
});

test("a sentence in the loom starts an exact sibling continuation", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Continue from this sentence";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return stores.genStatus.active;
  }, toastModuleUrl)).toBe(false);

  const source = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!user) throw new Error("Sentence-branch fixture user node is missing");
    const sourceId = (stores.loomTree.children_of.get(user.id) ?? [])[0];
    const node = stores.loomTree.nodes.get(sourceId);
    return {
      parentId: user.id,
      sourceId,
      rawTokenIds: [...(node?.raw_token_ids ?? [])],
    };
  }, { moduleUrl: toastModuleUrl, prompt });

  await openWorkspace(page, "Branches");
  await loomView(page, "Path");
  const sourceCard = page.getByRole("list", { name: "Current conversation path" })
    .getByRole("listitem").filter({ hasText: fixtureResponse });
  const sentence = sourceCard.locator(".sentence").first();
  await expect(sentence).toContainText("This is a deterministic local Drowse runtime fixture.");
  const branchButton = sentence.getByRole("button", { name: "Branch after this sentence", exact: true });
  await sentence.hover();
  const branchLayout = await Promise.all([
    sourceCard.boundingBox(),
    branchButton.boundingBox(),
  ]);
  expect(branchLayout[0]).not.toBeNull();
  expect(branchLayout[1]).not.toBeNull();
  expect(branchLayout[1]!.y + branchLayout[1]!.height)
    .toBeLessThanOrEqual(branchLayout[0]!.y + branchLayout[0]!.height + 1);
  await branchButton.click();
  await expect.poll(() => page.evaluate(async ({ moduleUrl, parentId }) => {
    const stores = await import(moduleUrl);
    return (stores.loomTree.children_of.get(parentId) ?? []).length;
  }, { moduleUrl: toastModuleUrl, parentId: source.parentId })).toBe(2);
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return stores.genStatus.active;
  }, toastModuleUrl)).toBe(false);

  const fork = await page.evaluate(async ({ moduleUrl, parentId, sourceId }) => {
    const stores = await import(moduleUrl);
    const siblings = stores.loomTree.children_of.get(parentId) ?? [];
    const forkId = siblings.find((id: string) => id !== sourceId);
    const node = forkId ? stores.loomTree.nodes.get(forkId) : null;
    return {
      activeId: stores.loomTree.active_node_id,
      forkId: forkId ?? null,
      parentId: node?.parent_id ?? null,
      rawTokenIds: [...(node?.raw_token_ids ?? [])],
    };
  }, { moduleUrl: toastModuleUrl, parentId: source.parentId, sourceId: source.sourceId });

  expect(fork.forkId).not.toBeNull();
  expect(fork.activeId).toBe(fork.forkId);
  expect(fork.parentId).toBe(source.parentId);
  expect(fork.rawTokenIds).toEqual(source.rawTokenIds);
  await expect(loomPage(page).getByRole("group", { name: "Loom views" }).getByRole("button", { name: /^Options/ })).toContainText("2");
});

test("loom projections stay synchronized across path, options, and starred points", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Show the synchronized loom views";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await page.getByRole("button", { name: "Reroll assistant message" }).click();
  await waitForReply(page);

  await openWorkspace(page, "Branches");
  const views = loomPage(page).getByRole("group", { name: "Loom views" });
  await expect(views).toBeVisible();

  await loomView(page, "Path");
  const path = page.getByRole("list", { name: "Current conversation path" });
  await expect(path.getByRole("listitem")).toHaveCount(2);
  await expect(path.getByText(prompt, { exact: true })).toBeVisible();
  await expect(path.getByRole("button", { name: "Branch after this sentence" })).toBeEnabled();

  await loomView(page, "Options");
  const options = page.getByRole("list", { name: "Alternative paths" });
  await expect(options.getByRole("listitem")).toHaveCount(2);
  const turnAction = async (name: string) => {
    await options.getByRole("button", { name: "Actions for option 1", exact: true }).click();
    await page.getByRole("menu", { name: "Turn actions" }).getByRole("menuitem", { name, exact: true }).click();
  };
  await turnAction("Star it");
  await expect(views.getByRole("button", { name: /^Starred/ })).toContainText("1");

  await loomView(page, "Starred");
  const starred = page.getByRole("list", { name: "Starred conversation points" });
  await expect(starred).toContainText(fixtureResponse);
  await expect(starred.getByText(/^Nothing is starred yet/)).toHaveCount(0);
  await loomView(page, "Options");
  await turnAction("Take the star off");
  await loomView(page, "Starred");
  await expect(starred.getByText(/^Nothing is starred yet/)).toBeVisible();

  await loomView(page, "Map");
  await expect(passages(page)).toHaveCount(2);
  await expect(passages(page).filter({ hasText: fixtureResponse })).toContainText("×2");
});

test("the loom exposes every generated token as an exact branch point", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Show every token in the loom";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  await expect.poll(() => page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!user) return 0;
    const nodeId = (stores.loomTree.children_of.get(user.id) ?? [])[0];
    return stores.loomTree.nodes.get(nodeId)?.tokens?.length ?? 0;
  }, { moduleUrl: toastModuleUrl, prompt })).toBeGreaterThan(0);

  const generated = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!user) throw new Error("Token-loom fixture user node is missing");
    const nodeId = (stores.loomTree.children_of.get(user.id) ?? [])[0];
    const node = stores.loomTree.nodes.get(nodeId);
    return {
      userId: user.id,
      nodeId,
      tokens: node?.tokens?.map((token: { text: string }) => token.text) ?? [],
      rawTokenIds: [...(node?.raw_token_ids ?? [])],
    };
  }, { moduleUrl: toastModuleUrl, prompt });

  await openWorkspace(page, "Branches");
  await loomView(page, "Path");
  const card = page.getByRole("list", { name: "Current conversation path" })
    .getByRole("listitem").filter({ hasText: fixtureResponse });
  const tokenNodes = card.getByRole("button", { name: /^Open token \d+: / });
  await expect(tokenNodes).toHaveCount(generated.tokens.length);
  await expect(card).toContainText("deterministic");

  const targetIndex = Math.min(2, generated.tokens.length - 1);
  const siblingCountBefore = await page.evaluate(async ({ moduleUrl, parentId }) => {
    const stores = await import(moduleUrl);
    return (stores.loomTree.children_of.get(parentId) ?? []).length;
  }, { moduleUrl: toastModuleUrl, parentId: generated.userId });
  await tokenNodes.nth(targetIndex).click();
  const tokenTools = inspector(page).getByRole("region", { name: "Token", exact: true });
  await expect(tokenTools.getByRole("heading", { name: generated.tokens[targetIndex].trim(), exact: true })).toBeVisible();
  await tokenTools.getByRole("list", { name: "Alternatives at this position" })
    .getByRole("button", { name: /^Branch with / }).first().click();
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return stores.loomTree.active_node_id;
  }, toastModuleUrl)).not.toBe(generated.nodeId);
  await expect.poll(() => page.evaluate(async ({ moduleUrl, parentId }) => {
    const stores = await import(moduleUrl);
    return (stores.loomTree.children_of.get(parentId) ?? []).length;
  }, { moduleUrl: toastModuleUrl, parentId: generated.userId })).toBe(siblingCountBefore + 1);
  const fork = await page.evaluate(async ({ moduleUrl, parentId, sourceId }) => {
    const stores = await import(moduleUrl);
    const siblings = stores.loomTree.children_of.get(parentId) ?? [];
    const forkId = siblings.find((id: string) => id !== sourceId);
    const source = stores.loomTree.nodes.get(sourceId);
    const node = forkId ? stores.loomTree.nodes.get(forkId) : null;
    return {
      sourceRawTokenIds: [...(source?.raw_token_ids ?? [])],
      forkRawTokenIds: [...(node?.raw_token_ids ?? [])],
    };
  }, {
    moduleUrl: toastModuleUrl,
    parentId: generated.userId,
    sourceId: generated.nodeId,
  });
  expect(fork.sourceRawTokenIds).toEqual(generated.rawTokenIds);
  // The fork keeps every token before the branch point and replaces the one at it.
  expect(fork.forkRawTokenIds.slice(0, targetIndex)).toEqual(generated.rawTokenIds.slice(0, targetIndex));
  expect(fork.forkRawTokenIds[targetIndex]).not.toBe(generated.rawTokenIds[targetIndex]);
});

test("a token replaced from the Loom streams its new branch visibly on the Loom page", async ({ page }, testInfo) => {
  // The worker fixture writes a token every two seconds here, slow enough to watch the branch grow.
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFixtureWorkbench(page, "&fixtureSlow=1");
  const prompt = "Watch this branch grow.";
  await composer(page).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse, { timeout: 45_000 });
  await waitForReply(page);
  const original = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const user = [...stores.loomTree.nodes.values()].find((node: { text: string }) => node.text === prompt);
    const id = (stores.loomTree.children_of.get(user.id) ?? [])[0];
    return { userId: user.id, id, saved: JSON.stringify(stores.loomTree.nodes.get(id)) };
  }, { moduleUrl: toastModuleUrl, prompt });

  await openWorkspace(page, "Branches");
  await loomView(page, "Path");
  await loomPage(page).getByRole("button", { name: /^Open token 3: / }).click();
  const act = inspector(page).getByRole("region", { name: "Token", exact: true })
    .getByRole("region", { name: "Act on this token", exact: true });
  await act.getByRole("button", { name: "Branch here", exact: true }).click();
  await act.getByRole("textbox", { name: "Branch with", exact: true }).fill("Authored ");
  await act.getByRole("button", { name: "Branch", exact: true }).click();
  await loomView(page, "Map");

  // The new reply grows as its own passage on the map, with a caret where it is being written.
  const loom = loomPage(page);
  const caret = loom.locator(".passage .lines .caret");
  await expect(caret).toHaveCount(1, { timeout: 20_000 });
  const forkId = await page.evaluate(async url => (await import(url)).loomTree.active_node_id, toastModuleUrl);
  expect(forkId).not.toBe(original.id);
  const card = loom.locator(".passage").filter({ has: page.locator(".lines .caret") });
  await expect(card).toContainText("Authored", { timeout: 20_000 });
  const written = async () => (await card.locator(".lines").innerText()).length;
  const textNow = await written();
  await expect.poll(written, { timeout: 20_000 }).toBeGreaterThan(textNow);
  await card.screenshot({ path: testInfo.outputPath("replacement-streaming.png") });
  await expect(caret).toHaveCount(0, { timeout: 60_000 });
  await waitForReply(page);

  const final = await page.evaluate(async ({ moduleUrl, id, userId }) => {
    const stores = await import(moduleUrl);
    const node = stores.loomTree.nodes.get(stores.loomTree.active_node_id);
    return {
      original: JSON.stringify(stores.loomTree.nodes.get(id)),
      id: node.id, parent: node.parent_id, text: node.text,
      siblings: (stores.loomTree.children_of.get(userId) ?? []).length,
    };
  }, { moduleUrl: toastModuleUrl, id: original.id, userId: original.userId });
  expect(final.original).toBe(original.saved);
  expect(final.id).toBe(forkId);
  expect(final.parent).toBe(original.userId);
  expect(final.siblings).toBe(2);
  expect(final.text).toContain("Authored ");
});

test("arbitrary role labels and structural role swaps survive generation", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("button", { name: /→/ }).first().click();
  await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    stores.samplingState.user_role = "critic";
    stores.samplingState.assistant_role = "guide";
  }, toastModuleUrl);

  await expect(page.getByRole("combobox", { name: "You write as" })).toHaveValue("critic");
  await expect(page.getByRole("combobox", { name: "Model writes as" })).toHaveValue("guide");
  await page.getByRole("button", { name: "Swap", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "You write as" })).toHaveValue("guide");
  await expect(page.getByRole("combobox", { name: "Model writes as" })).toHaveValue("critic");

  const prompt = "Continue this role-swapped scene";
  await page.getByRole("textbox", { name: "Compose as guide" }).fill(prompt);
  await sendButton(page).click();
  // The model now writes the user's seat, so its reply is a user turn.
  await expect(page.locator(".chat .msg").last()).toContainText(fixtureResponse);
  await waitForReply(page);

  const roles = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const authored = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!authored) throw new Error("Role-swapped authored node is missing");
    const generatedId = (stores.loomTree.children_of.get(authored.id) ?? [])[0];
    const generated = stores.loomTree.nodes.get(generatedId);
    return {
      authored: [authored.role, authored.role_label],
      generated: [generated?.role, generated?.role_label],
    };
  }, { moduleUrl: toastModuleUrl, prompt });
  expect(roles).toEqual({
    authored: ["assistant", "guide"],
    generated: ["user", "critic"],
  });
});

test("custom roles can be entered directly, open their settings, and are used for generation", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("button", { name: /→/ }).first().click();

  const generatedRole = page.getByRole("combobox", { name: "Model writes as" });
  await generatedRole.fill("critic");
  await expect(generatedRole).toHaveValue("critic");

  await page.getByRole("button", { name: "Role settings" }).click();
  await expect(page.locator("main h1")).toHaveText("Artifacts");
  await expect(artifactsSection(page, "Roles")).toHaveAttribute("aria-current", "page");
  await selectRoom(page, "Workbench");
  await expect(generatedRole).toHaveValue("critic");

  const prompt = "Review this as a critic";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  const generated = await page.evaluate(async ({ moduleUrl, prompt }) => {
    const stores = await import(moduleUrl);
    const authored = [...stores.loomTree.nodes.values()].find(
      (node: { text: string }) => node.text === prompt,
    );
    if (!authored) throw new Error("Custom-role authored node is missing");
    const generatedId = (stores.loomTree.children_of.get(authored.id) ?? [])[0];
    const node = stores.loomTree.nodes.get(generatedId);
    return [node?.role, node?.role_label];
  }, { moduleUrl: toastModuleUrl, prompt });
  expect(generated).toEqual(["assistant", "critic"]);
});

test("raw completion mode submits and preserves a flat base-model buffer", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("group", { name: "Format" }).first().getByRole("button", { name: "Raw", exact: true }).click();
  const buffer = page.getByLabel("Completion buffer", { exact: true });
  await expect(buffer).toBeVisible();
  const editor = buffer.getByRole("textbox", { name: "Editable completion buffer" });
  await editor.fill("Raw prefix: ");
  await buffer.getByRole("button", { name: "Continue text", exact: true }).click();
  await expect(editor).toHaveValue(`Raw prefix: ${fixtureResponse}`);
  await expect.poll(() => page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return stores.genStatus.active;
  }, toastModuleUrl)).toBe(false);

  const rawNodes = await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    return [...stores.loomTree.nodes.values()].map(
      (node: { text: string; role: string }) => ({ text: node.text, role: node.role }),
    );
  }, toastModuleUrl);
  expect(rawNodes.some((node) => node.text === "Raw prefix: " && node.role === "user")).toBe(true);
  expect(rawNodes.some((node) => node.text === fixtureResponse && node.role === "assistant")).toBe(true);
});

test("online local generation never sends prompts or activations", async ({ page }) => {
  await openFixtureWorkbench(page);
  const promptSentinel = "DROWSE_PRIVATE_PROMPT_7f6fbb8b";
  const activationSentinel = "DROWSE_PRIVATE_ACTIVATION_2384d3d1";
  const requests: Array<{ url: string; body: string }> = [];
  page.on("request", (request) => {
    requests.push({ url: request.url(), body: request.postData() ?? "" });
  });

  const composer = page.getByRole("textbox", { name: /^Compose as / });
  await composer.fill(`${promptSentinel} ${activationSentinel}`);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  for (const request of requests) {
    expect(decodeURIComponent(request.url)).not.toContain(promptSentinel);
    expect(decodeURIComponent(request.url)).not.toContain(activationSentinel);
    expect(request.body).not.toContain(promptSentinel);
    expect(request.body).not.toContain(activationSentinel);
  }
  expect(
    requests.filter((request) => new URL(request.url).origin !== new URL(devUrl).origin),
  ).toEqual([]);
});

test("browser transcript YAML exports and imports through the worker runtime", async ({ page }) => {
  await openFixtureWorkbench(page);
  const prompt = "Round-trip this local transcript";
  await page.getByRole("textbox", { name: /^Compose as / }).fill(prompt);
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await waitForReply(page);

  const drawer = await openTranscriptDrawer(page);
  await drawer.getByRole("button", { name: "preview YAML" }).click();
  const rendered = drawer.getByRole("textbox", { name: "Rendered transcript YAML" });
  await expect(rendered).toHaveValue(/drowse_transcript: 3/);
  await expect(rendered).toHaveValue(new RegExp(prompt));
  const yaml = await rendered.inputValue();

  await drawer.getByRole("tab", { name: "Import" }).click();
  const before = await page.evaluate(async (moduleUrl) => (await import(moduleUrl)).loomTree.nodes.size, toastModuleUrl);
  await drawer.getByRole("textbox", { name: "Transcript YAML to import" }).fill(yaml);
  await drawer.getByRole("button", { name: "Import", exact: true }).click();
  await expect.poll(() => page.evaluate(async (moduleUrl) => (await import(moduleUrl)).loomTree.nodes.size, toastModuleUrl))
    .toBeGreaterThan(before);
  await expect(drawer.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(
    page.locator(".chat .log").getByText(prompt, { exact: true }),
  ).toBeVisible();
});

test("worker-backed fixture restores its loom and generates offline without redownloading", async ({
  context,
  page,
}) => {
  await openFixtureWorkbench(page);
  const composer = page.getByRole("textbox", { name: /^Compose as / });
  await composer.fill("Persist this conversation across reload");
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await waitForReply(page);

  const artifactRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(".fixture.bin")) artifactRequests.push(request.url());
  });
  await openInstalledFixtureWorkbench(page);
  expect(artifactRequests).toEqual([]);
  await expect(
    page.locator(".chat .log")
      .getByText("Persist this conversation across reload", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);

  const offlineRequests: string[] = [];
  page.on("request", (request) => offlineRequests.push(request.url()));
  await context.setOffline(true);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Generate entirely offline");
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  expect(offlineRequests).toEqual([]);
});

test("deleting the active model unloads it and removes its files and packs while preserving chats", async ({
  page,
}) => {
  await openFixtureWorkbench(page);
  const composer = page.getByRole("textbox", { name: /^Compose as / });
  await composer.fill("Delete this model-specific conversation");
  await sendButton(page).click();
  await expect(page.getByRole("button", { name: /^Stop$/i })).toBeEnabled();

  const modelControls = await openModelAndStorage(page);
  const installedModels = modelControls.getByRole("region", { name: "Downloaded models" });
  await installedModels.getByRole("button", { name: "Delete", exact: true }).click();
  await installedModels.getByRole("button", { name: "Delete model", exact: true }).click();

  await page.waitForURL(`${devUrl}/app?fixture=1&choose=1`);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("drowse.entry.v1"))).toBeNull();
  await expect.poll(async () => fixtureDeletionSnapshot(page)).toEqual({
    install: null,
    session: expect.objectContaining({
      modelVariantId: "qwen3-1.7b-fixture",
      tree: expect.objectContaining({
        nodes: expect.arrayContaining([
          expect.objectContaining({ role: "user", text: "Delete this model-specific conversation" }),
        ]),
      }),
    }),
    packIds: [],
    remaining: [],
  });
});

test("an idle tab cooperatively transfers the exclusive GPU lock", async ({ context, page }) => {
  await openFixtureWorkbench(page);
  await expect.poll(() => page.evaluate(async () =>
    (await navigator.locks.query()).held?.some((lock) => lock.name === "drowse-webgpu-runtime") ?? false
  )).toBe(true);

  const requester = await context.newPage();
  await requester.goto(`${devUrl}/app?fixture=1`);
  await continueFromChatHome(requester);

  await expect(requester.locator(".shell")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".shell")).toHaveCount(0);
  await expect.poll(() => requester.evaluate(async () =>
    (await navigator.locks.query()).held?.some((lock) => lock.name === "drowse-webgpu-runtime") ?? false
  )).toBe(true);
});

test("exclusive GPU ownership survives repeated cooperative tab transfers", async ({
  context,
  page,
}) => {
  const pageErrors: string[] = [];
  context.on("page", (candidate) => {
    candidate.on("pageerror", (error) => pageErrors.push(error.message));
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openFixtureWorkbench(page);

  let owner = page;
  for (let index = 0; index < 6; index += 1) {
    const requester = await context.newPage();
    await requester.goto(`${devUrl}/app?fixture=1`);
    await continueFromChatHome(requester);

    await expect(requester.locator(".shell")).toBeVisible({ timeout: 15_000 });
    await expect(owner.locator(".shell")).toHaveCount(0);
    await expect.poll(() => requester.evaluate(async () =>
      (await navigator.locks.query()).held?.filter(
        (lock) => lock.name === "drowse-webgpu-runtime",
      ).length ?? 0
    )).toBe(1);
    owner = requester;
  }

  expect(pageErrors).toEqual([]);
});

test("a busy owner explicitly approves takeover before generation is stopped", async ({
  context,
  page,
}) => {
  await openFixtureWorkbench(page, "&fixtureSlow=1");
  const requester = await context.newPage();
  await requester.goto(`${devUrl}/app?fixture=1&choose=1`);
  await expect(
    requester.getByRole("heading", { name: "Models", exact: true }),
  ).toBeVisible();
  await expect(requester.getByRole("list", { name: "Chat models" }).getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await requester.getByRole("link", { name: "Chats", exact: true }).click();
  await expect(chatsHeading(requester)).toHaveText("Chats");

  await page.getByRole("textbox", { name: /^Compose as / }).fill("Keep the runtime busy");
  await sendButton(page).click();
  await expect(page.getByRole("button", { name: /^Stop$/i })).toBeEnabled();
  await continueFromChatHome(requester);

  const dialog = page.getByRole("alertdialog", { name: "Another tab wants to use the GPU" });
  await expect(dialog).toBeVisible();
  const keep = dialog.getByRole("button", { name: "Keep working here" });
  const release = dialog.getByRole("button", { name: "Let it have the model" });
  await expect(keep).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(release).toBeFocused();
  await release.click();

  await expect(requester.locator(".shell")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".shell")).toHaveCount(0);
});

test("loom tree, node menu, and modal are fully keyboard scoped", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Create loom nodes");
  await sendButton(page).click();
  await waitForReply(page);

  await openWorkspace(page, "Branches");
  const items = passages(page);
  await expect(items).toHaveCount(2);
  // The map takes the keyboard; the arrow keys go from one passage to another.
  const map = loomPage(page).getByRole("application", { name: /^Every way this conversation has gone/ });
  await map.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(items.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(items.last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+F10");

  const menu = page.getByRole("menu", { name: "Turn actions" });
  await expect(menu).toBeVisible();
  const menuItems = menu.getByRole("menuitem");
  await expect(menuItems.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menuItems.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(map).toBeFocused();

  const visibleActions = loomPage(page).getByRole("button", { name: "More", exact: true });
  // (Those of the passage before fade out, inert, while these come in.)
  await expect(visibleActions).toHaveCount(1);
  await visibleActions.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await settle(page);
  const menuBox = (await menu.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(menuBox.x).toBeGreaterThanOrEqual(8);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width - 8);
  expect(menuBox.y).toBeGreaterThanOrEqual(8);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(viewport.height - 8);
  await page.keyboard.press("Escape");
  await expect(visibleActions).toBeFocused();

  await map.focus();
  await page.keyboard.press("Shift+F10");
  await menu.getByRole("menuitem", { name: "Edit this turn…" }).click();
  const modal = page.getByRole("dialog", { name: "Edit turn" });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("textbox", { name: "Node text" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(map).toBeFocused();
});

test("a reserved branch cannot be deleted and a rejected mutation keeps the loom visible", async ({ page }) => {
  await installFixtureTreeDeleteFailure(page);
  await openFixtureWorkbench(page);
  await page.getByRole("textbox", { name: /^Compose as / }).fill("Create a branch to protect");
  await sendButton(page).click();
  await expect(page.locator(".msg .dw-said").last()).toContainText(fixtureResponse);
  await waitForReply(page);

  const result = await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    const nodeId = stores.loomTree.active_node_id;
    if (!nodeId) throw new Error("Fixture conversation has no active Loom node");
    const before = stores.loomTree.nodes.size;

    stores.genStatus.active = true;
    stores.loomTree.pendingNodeId = nodeId;
    await stores.loomDelete(nodeId);
    const guardedToast = stores.toasts.entries.at(-1)?.message ?? null;

    stores.genStatus.active = false;
    (globalThis as typeof globalThis & { __drowseFailNextTreeDelete?: boolean })
      .__drowseFailNextTreeDelete = true;
    await stores.loomDelete(nodeId);
    stores.genStatus.active = true;
    stores.loomTree.pendingNodeId = nodeId;
    return {
      nodeId,
      before,
      after: stores.loomTree.nodes.size,
      treeError: stores.loomTree.error,
      guardedToast,
      rejectedToast: stores.toasts.entries.at(-1)?.message ?? null,
    };
  }, toastModuleUrl);
  expect(result.after).toBe(result.before);
  expect(result.treeError).toBeNull();
  expect(result.guardedToast).toBe(
    "Finish or stop the current reply before deleting this branch.",
  );
  expect(result.rejectedToast).toBe(
    "Finish or stop the current reply before changing that part of the conversation.",
  );

  await openWorkspace(page, "Branches");
  await expect(page.getByText("The loom could not load.", { exact: true })).toHaveCount(0);
  const menu = await passageMenu(page, passages(page).filter({ hasText: fixtureResponse }));
  await expect(menu.getByRole("menuitem", { name: "Cut this branch…" })).toBeDisabled();

  await page.evaluate(async (moduleUrl) => {
    const stores = await import(moduleUrl);
    stores.genStatus.active = false;
    stores.loomTree.pendingNodeId = null;
  }, toastModuleUrl);
});

test("unsupported authoring commands are filtered before runtime requests", async ({ page }) => {
  await openFixtureWorkbench(page);
  await page.getByRole("button", { name: "Search everything (⌘K)", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Search everything", exact: true });
  const search = palette.getByRole("combobox", { name: "Search everything" });
  await search.fill("templates");
  await expect(palette.getByRole("option", { name: /template/i })).toHaveCount(0);
  await search.fill("build a probe");
  await expect(palette.getByRole("option", { name: /build a probe/i })).toHaveCount(0);
  // A supported command is still found.
  await search.fill("transcript");
  await expect(palette.getByRole("option", { name: /transcript/i }).first()).toBeVisible();
});

test("error notifications are sticky and timed notifications pause while inspected", async ({
  page,
}) => {
  await openFixtureWorkbench(page);
  const errorTtl = await page.evaluate(async (moduleUrl) => {
    const store = await import(moduleUrl);
    const id = store.pushToast("Persistent fixture error", { kind: "error" });
    return store.toasts.entries.find((toast: { id: number }) => toast.id === id)?.ttlMs;
  }, toastModuleUrl);
  expect(errorTtl).toBeNull();
  const error = page.getByRole("alert").filter({ hasText: "Persistent fixture error" });
  await expect(error).toBeVisible();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const toast = (await error.boundingBox())!;
      const header = (await page.locator("header.dw-top").boundingBox())!;
      return toast.y >= header.y + header.height;
    }).toBe(true);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("menu", { name: "Menu", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(error).toBeVisible();
  }
  await error.getByRole("button", { name: /Dismiss notification/ }).click();
  await expect(error).toHaveCount(0);

  await page.evaluate(async (moduleUrl) => {
    const store = await import(moduleUrl);
    store.pushToast("Pause this notification", { ttlMs: 800 });
  }, toastModuleUrl);
  const notice = page.getByRole("status").filter({ hasText: "Pause this notification" });
  await expect(notice).toBeVisible();
  await notice.hover();
  await page.waitForTimeout(1_000);
  await expect(notice).toBeVisible();
  await page.mouse.move(1, 1);
  await expect(notice).toHaveCount(0);
});

test("portable pack management remains available when browser fitting is disabled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixtureWorkbench(page);
  await selectRoom(page, "Artifacts");
  const sections = page.getByRole("group", { name: "Artifacts sections", exact: true });
  await expect(sections.getByRole("button", { name: "Build", exact: true })).toHaveCount(0);
  await sections.getByRole("button", { name: "Packs", exact: true }).click();
  await expect(sections.getByRole("button", { name: "Packs", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("production build excludes the deterministic fixture", async () => {
  const assetsDirectory = resolve("dist-hosted", "assets");
  const scripts = (await readdir(assetsDirectory)).filter((name) => name.endsWith(".js"));
  const sources = await Promise.all(
    scripts.map((name) => readFile(resolve(assetsDirectory, name), "utf8")),
  );
  const productionJavaScript = sources.join("\n");

  expect(productionJavaScript).not.toContain("development-fixture");
  expect(productionJavaScript).not.toContain("DeterministicFakeRuntime");
  expect(productionJavaScript).not.toContain("fixtureHostedRuntime");
  expect(productionJavaScript).not.toContain("fixture.invalid");
  expect((await readdir(assetsDirectory)).filter((name) => name.endsWith(".bin"))).toEqual([]);
});

test("installed PWA shell remains available offline without preloading the model engine", async ({ context, page }) => {
  const assetNames = await readdir(resolve("dist-hosted", "assets"));
  // The melatonin engine (its backend chunk, package chunk and wasm) loads with the first model.
  const engineAssets = assetNames
    .filter((name) => /^(?:drowse-melatonin-[A-Za-z0-9_-]+\.js|melatoninBackend-[A-Za-z0-9_-]+\.js|melatonin_wasm_bg-[A-Za-z0-9_-]+\.wasm)$/u.test(name));
  expect(engineAssets).toHaveLength(3);
  const shellRegistries = assetNames.filter((name) => /^registry-[A-Za-z0-9_-]+\.js$/u.test(name));
  expect(shellRegistries.length).toBeGreaterThan(0);

  await page.goto("/");
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service workers unavailable");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  for (const name of engineAssets) {
    expect(await page.evaluate(async (url) => Boolean(await caches.match(url)), `/assets/${name}`)).toBe(false);
  }
  for (const name of shellRegistries) {
    expect(await page.evaluate(async (url) => Boolean(await caches.match(url)), `/assets/${name}`)).toBe(true);
  }

  await context.setOffline(true);
  await page.goto("/app", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("link", { name: "Drowse home" })).toBeVisible();
  await expect(page.locator("#models-title")).toBeVisible();
});

pwaTest("an installed PWA update waits for consent and reloads without clearing local data", async ({
  page,
}, testInfo) => {
  pwaTest.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();

  await page.goto("/");
  await page.evaluate(async () => {
    localStorage.setItem("drowse-pwa-upgrade-test", "retained");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  expect((await page.request.post("/__drowse_test__/update")).status()).toBe(204);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });

  const notice = page.getByRole("status").filter({ hasText: "A Drowse update is ready." });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("button", { name: "Update and reload" })).toBeVisible();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // The notice stays on screen beside the page at every width.
    await expect.poll(() => notice.evaluate((element, width) => {
      const bounds = element.getBoundingClientRect();
      return bounds.x >= 0 && bounds.right <= width && bounds.bottom <= 900;
    }, width)).toBe(true);
    expect(await notice.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(notice.getByRole("button", { name: "Update later" })).toBeVisible();
  }
  await notice.getByRole("button", { name: "Update later" }).click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
  await page.reload();
  await expect(notice).toHaveCount(0);
  await page.clock.fastForward(3_600_000);
  await expect(notice).toBeVisible();
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    notice.getByRole("button", { name: "Update and reload" }).click(),
  ]);

  await expect(page.getByRole("main").getByRole("link", { name: "Open drowse", exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("drowse-pwa-upgrade-test"))).toBe("retained");
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return {
      controlled: Boolean(navigator.serviceWorker.controller),
      active: registration?.active?.state ?? null,
      waiting: Boolean(registration?.waiting),
      installing: Boolean(registration?.installing),
    };
  })).toEqual({ controlled: true, active: "activated", waiting: false, installing: false });
});
