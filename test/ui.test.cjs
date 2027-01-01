const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { example, fake, render } = require("./harness.cjs");

const dist = path.join(__dirname, "..", "dist");
const PAGE_CSS = "body{font-family:system-ui;margin:0;padding:8px}";

async function open(browser, h, opts = {}) {
  const page = await browser.newPage({ viewport: opts.viewport ?? { width: 820, height: 900 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e));
  if (h) await page.exposeFunction("toPlugin", async (id, m) => { assert.equal(id, "test.script"); return h.send(m); });
  await page.setContent("<style>" + PAGE_CSS + (opts.theme ?? "") + "</style><div id=note>" + render(opts.md) + "</div>");
  await page.addStyleTag({ path: path.join(dist, "pages.css") });
  if (h) await page.evaluate(() => { window.webviewApi = { postMessage: (id, m) => window.toPlugin(id, m) }; });
  await page.addScriptTag({ path: path.join(dist, "viewer.js") });
  return { page, errors, rerender: (md) => page.evaluate((html) => (document.getElementById("note").innerHTML = html), render(md)) };
}

test("browser: tabs, controls, save, re-render, drafts, conflicts, read-only, mobile, dark theme", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const h = fake();
    await h.init();
    const { page, errors, rerender } = await open(browser, h);
    await page.getByText("No answers saved yet.").waitFor();

    // tabs with keyboard
    const tabs = page.getByRole("tab");
    assert.equal(await page.locator(".ip-static-note").count(), 0, "the preview notice goes once the script runs");
    assert.equal(await tabs.count(), 3);
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.getByRole("tab", { name: "Costs" }).getAttribute("aria-selected"), "true");
    assert.ok(await page.getByRole("cell", { name: "Heating (estimated)" }).isVisible());
    await page.keyboard.press("ArrowLeft");

    // answer on the first tab
    await page.getByRole("button", { name: "Higher", exact: true }).click();
    await page.getByRole("button", { name: "Maybe", exact: true }).click();
    await page.getByRole("button", { name: "4 ★" }).click();
    if (process.env.SCREENSHOT) await page.locator(".ip-shell").screenshot({ path: path.join(__dirname, "..", "images", "preview.png") });
    await page.getByRole("tab", { name: "Costs" }).click();
    await page.getByLabel("Maximum offer").fill("218998.755");
    await page.getByText("Check the highlighted numbers", { exact: false }).waitFor();
    assert.equal(await page.locator(".ip-save").isDisabled(), true);
    await page.getByLabel("Maximum offer").fill("218998.75");
    await page.getByRole("tab", { name: "Visit" }).click();
    await page.getByLabel("Visited on").fill("2026-12-20");
    await page.getByLabel("Roof").check();
    await page.getByLabel("Garage condition").selectOption("Usable");
    await page.getByLabel("Worth a second visit").check();
    await page.getByLabel("What stood out?").fill("Hello <b>world</b>");
    await page.getByLabel("Personal observations").fill("Quiet street.\nCheck the river path.");
    await page.getByRole("tab", { name: "Overview" }).click();
    assert.ok(await page.getByLabel("Personal observations").isVisible(), "notes box shows on every tab");
    await page.getByRole("tab", { name: "Visit" }).click();
    await page.getByText("Unsaved changes", { exact: false }).waitFor();

    // a re-render (sync, or the generator updating the page) keeps the draft and the selected tab
    await page.waitForTimeout(800);
    await rerender();
    await page.getByText("Restored unsaved changes", { exact: false }).waitFor();
    assert.equal(await page.getByRole("tab", { name: "Visit" }).getAttribute("aria-selected"), "true");
    assert.equal(await page.getByLabel("What stood out?").inputValue(), "Hello <b>world</b>");

    await page.locator(".ip-save").click();
    await page.getByText("Saved. A new answer note was added", { exact: false }).waitFor();
    assert.equal(h.answers().length, 1);
    assert.equal(h.source.body, example);

    await rerender();
    await page.getByText("Saved ", { exact: false }).waitFor();
    await page.getByRole("tab", { name: "Overview" }).click();
    assert.equal(await page.getByRole("button", { name: "Higher", exact: true }).getAttribute("aria-pressed"), "true");
    await page.getByRole("tab", { name: "Costs" }).click();
    assert.equal(await page.getByLabel("Maximum offer").inputValue(), "218998.75");
    assert.equal(await page.getByLabel("Personal observations").inputValue(), "Quiet street.\nCheck the river path.");

    // discard
    await page.getByLabel("Estimated DIY hours").fill("12");
    await page.getByRole("button", { name: "Discard changes" }).click();
    assert.equal(await page.getByLabel("Estimated DIY hours").inputValue(), "");

    // another device saved offline: reconcile per field
    const first = h.answers()[0];
    const child = (id, edit) => ({ ...first, id, title: first.title + id[0],
      body: edit(first.body.replace(/"parents":\[\]/, '"parents":["' + first.id + '"]')) });
    h.notes.push(child("e".repeat(32), (b) => b));
    h.notes.push(child("d".repeat(32), (b) => b.replace("Hello \\u003cb\\u003eworld", "Offline \\u003cb\\u003eworld")
      .replace(/"at":"[^"]+"/, '"at":"2099-01-01T00:00:00.000Z"')));
    await rerender();
    await page.getByText("Pick one value for each", { exact: false }).waitFor();
    assert.equal(await page.locator(".ip-save").isDisabled(), true);
    await page.getByRole("button", { name: /^Offline/ }).click();
    await page.locator(".ip-save").click();
    await page.getByText("Saved. A new answer note was added", { exact: false }).waitFor();
    const last = JSON.parse(h.answers().at(-1).body.split("\n").at(-2));
    assert.equal(last.parents.length, 2);
    assert.match(last.values.visitNotes, /^Offline/);
    assert.deepEqual(errors, []);

    // read-only without the plugin (export, other apps): every tab visible, answers listed, no buttons
    const ro = await open(browser, null);
    await ro.page.getByText("Read-only here", { exact: false }).waitFor();
    assert.equal(await ro.page.locator(".ip-save").isVisible(), false);
    // no viewer script at all (print/export): panels stacked with headings
    const st = await browser.newPage();
    await st.setContent("<div>" + render() + "</div>");
    await st.addStyleTag({ path: path.join(dist, "pages.css") });
    assert.equal(await st.locator(".ip-panel-title:visible").count(), 3);
    assert.equal(await st.locator(".ip-tabs").isVisible(), false);

    // mobile width: nothing overflows sideways
    const m = await open(browser, fake(), { viewport: { width: 360, height: 780 } });
    await m.page.getByRole("tab", { name: "Visit" }).click();
    assert.ok(await m.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    // slideshow: arrows, counter and keyboard; still swipeable without the viewer script
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const gal = example.replace("updated: 2026-12-28", "updated: 2026-12-28\nimages:\n  - " + png + "\n  - {src: " + png + ", caption: Back yard}\n  - " + png);
    const g = await open(browser, fake(gal), { md: gal });
    await g.page.getByText("1 / 3").waitFor();
    await g.page.getByRole("button", { name: "Next image" }).click();
    await g.page.getByText("2 / 3").waitFor();
    await g.page.locator(".ip-slides").press("ArrowRight");
    await g.page.getByText("3 / 3").waitFor();
    await g.page.getByRole("button", { name: "Next image" }).click();
    await g.page.getByText("1 / 3").waitFor();
    assert.equal(await g.page.locator("figcaption").textContent(), "Back yard");

    // dark theme via Joplin's variables
    const d = await open(browser, fake(), { theme: ":root{--joplin-background-color:#1d2021;--joplin-color:#e8e8e8;--joplin-divider-color:#444}" });
    const bg = await d.page.locator(".ip-shell").evaluate((e) => getComputedStyle(e).backgroundColor);
    assert.equal(bg, "rgb(29, 32, 33)");
  } finally {
    await browser.close();
  }
});

test("browser: a '#ip-tab=' link opens that tab on the next page, even after the viewer is rebuilt", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const card = "```interactive\nid: home\ntitle: A home\nsubtitle: '[← Back to the Vibe check list](#ip-tab=Vibe%20check)'\n" +
      "tabs:\n  - title: Overview\n    markdown: hi\n  - title: Costs\n    markdown: c\n```\n\n[Footer link](#ip-tab=Research)\n";
    const list = "```interactive\nid: start\ntitle: Start Here\ntabs:\n  - title: Inbox (4)\n    markdown: a\n" +
      "  - title: Vibe check (2)\n    markdown: b\n  - title: Research (0)\n    markdown: c\n```\n";
    const pages = { "/card": card, "/list": list };
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.route("http://ip.test/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8",
      body: "<div id=note>" + render(pages[new URL(r.request().url()).pathname]) + "</div>" }));
    const load = async (p) => {
      await page.goto("http://ip.test" + p);
      await page.addStyleTag({ path: path.join(dist, "pages.css") });
      await page.addScriptTag({ path: path.join(dist, "viewer.js") });
    };
    await load("/card");
    await page.getByRole("link", { name: "← Back to the Vibe check list" }).click();
    await load("/list");                                   // a fresh viewer, as on a phone
    assert.equal(await page.getByRole("tab", { name: "Vibe check (2)" }).getAttribute("aria-selected"), "true");
    await load("/list");                                   // the wish is used once
    assert.equal(await page.getByRole("tab", { name: "Inbox (4)" }).getAttribute("aria-selected"), "true");
    await load("/card");
    await page.getByRole("link", { name: "Footer link" }).click();     // a link below the page works too
    await load("/list");
    assert.equal(await page.getByRole("tab", { name: "Research (0)" }).getAttribute("aria-selected"), "true");
  } finally {
    await browser.close();
  }
});

test("browser: an action button saves at once, with any unsaved answers, and confirms beside the buttons", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox"] });
  try {
    const md = "```interactive\nid: card\ntitle: A home\ntabs:\n  - title: Overview\n    fields:\n" +
      "      - {id: move, type: action, label: Stage, options: ['Next: Research', Not right now, Not for me]}\n" +
      "      - {id: rating, type: rating, label: Rating}\n```\n";
    const h = fake(md);
    await h.init();
    const { page, errors } = await open(browser, h, { md });
    await page.getByText("No answers saved yet.").waitFor();
    await page.getByRole("button", { name: "3 ★" }).click();
    await page.getByRole("button", { name: "Next: Research" }).click();
    await page.getByText("“Next: Research” saved.").waitFor();
    const snap = JSON.parse(h.answers()[0].body.match(/\{"format".*\}/)[0]);
    assert.equal(snap.values.move, "Next: Research");
    assert.equal(snap.values.rating, 3, "the unsaved rating went along with the press");
    assert.equal(await page.locator(".ip-save").isDisabled(), true, "nothing left unsaved");
    // the confirmation sits right under the buttons (the status line can be off screen) and the press stays marked
    assert.match(await page.locator(".ip-action-note").textContent(), /^✓ “Next: Research” saved at .+\.$/);
    assert.deepEqual(await page.locator(".ip-action[aria-pressed=true]").allTextContents(), ["Next: Research"]);
    await page.getByRole("button", { name: "Not for me" }).click();
    await page.locator(".ip-action-note", { hasText: "“Not for me” saved" }).waitFor();
    assert.deepEqual(await page.locator(".ip-action[aria-pressed=true]").allTextContents(), ["Not for me"]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
