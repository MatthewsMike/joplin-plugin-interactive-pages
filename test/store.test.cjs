const { test } = require("node:test");
const assert = require("node:assert/strict");
const { example, fake } = require("./harness.cjs");

const values = { vibe: "Higher", decision: "Maybe", appeal: 4, ceiling: 220000.5, hours: 0, visited: "2026-12-20",
  checks: ["Septic", "Roof"], garage: null, revisit: true, visitNotes: "<b>hey</b>\n``` | & stuff",
  notes: "Long thoughts.\n".repeat(400) };
const PAGE = "woodland-12";

async function ready() {
  const h = fake();
  await h.init();
  return h;
}

test("load with no answers, save, read back exact values; source note untouched", async () => {
  const h = await ready();
  const first = await h.send({ action: "load", page: PAGE });
  assert.ok(first.ok, first.error);
  assert.deepEqual(first.state.heads, []);
  assert.equal(first.state.values.vibe, null);
  const r = await h.send({ action: "save", page: PAGE, values, parents: [] });
  assert.ok(r.ok, r.error);
  assert.equal(h.folders.filter((f) => f.title === "Interactive Pages answers").length, 1);
  const [snap] = h.answers();
  assert.equal(snap.parent_id, h.folders.find((f) => f.title === "Interactive Pages answers").id);
  assert.match(snap.body, /\| Your vibe vs the score \| Higher \|/);
  assert.match(snap.body, /\| Maximum offer \| \$220,000\.50 \|/);
  assert.ok(!snap.body.includes("<b>"), "HTML is escaped in the readable table and JSON");
  const again = await h.send({ action: "load", page: PAGE });
  assert.deepEqual(again.state.values, values);
  assert.equal(h.source.body, example);
});

test("a stale save is refused and returns the newer state instead of overwriting", async () => {
  const h = await ready();
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  const r = await h.send({ action: "save", page: PAGE, values: { ...values, decision: "No" }, parents: [] });
  assert.equal(r.ok, false);
  assert.equal(r.stale, true);
  assert.equal(r.state.values.decision, "Maybe");
  assert.equal(h.answers().length, 1);
});

test("two offline saves become two heads; conflicts are per field; saving both parents reconciles", async () => {
  const h = await ready();
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  const base = h.answers()[0].id;
  await h.send({ action: "save", page: PAGE, values: { ...values, decision: "No" }, parents: [base] });
  // simulate another device that also saved on top of the first snapshot
  const other = h.answers()[1];
  h.notes.push({ ...other, id: "d".repeat(32), title: other.title.replace(/Z$/, "1Z"),
                 body: other.body.replace('"decision":"No"', '"decision":"Yes"').replace(/"at":"([^"]+)"/, '"at":"2099-01-01T00:00:00.000Z"') });
  const s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.heads.length, 2);
  assert.deepEqual(s.conflicts.map((c) => c.field), ["decision"]);
  assert.deepEqual(s.conflicts[0].choices.map((c) => c.value).sort(), ["No", "Yes"]);
  const r = await h.send({ action: "save", page: PAGE, values: { ...values, decision: "Yes" }, parents: s.heads.map((x) => x.id) });
  assert.ok(r.ok, r.error);
  const after = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(after.heads.length, 1);
  assert.equal(after.conflicts.length, 0);
});

test("missing parents, trashed and unreadable snapshots warn instead of blocking", async () => {
  const h = await ready();
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  const first = h.answers()[0];
  await h.send({ action: "save", page: PAGE, values: { ...values, appeal: 5 }, parents: [first.id] });
  first.deleted_time = 1;                                   // the older one went to the trash
  h.notes.push({ ...first, id: "e".repeat(32), deleted_time: 0, body: "edited by hand" });
  const s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.values.appeal, 5);
  assert.equal(s.missing, 1);
  assert.equal(s.unreadable, 1);
});

test("form changes: removed fields are carried forward, retyped answers are dropped, new fields default", async () => {
  const h = await ready();
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  h.source.body = example.replace(/      - id: hours\n        label: Estimated DIY hours\n        type: number\n        min: 0\n/, "")
    .replace("options: [Usable, Needs work, Replace, Unknown]", "options: [Good, Bad]")
    .replace("      - id: revisit", "      - id: newField\n        type: text\n        label: New question\n      - id: revisit");
  const s = (await h.send({ action: "load", page: PAGE })).state;
  assert.ok(!("hours" in s.values));
  assert.equal(s.values.newField, null);
  assert.equal(s.values.garage, null);
  const saved = await h.send({ action: "save", page: PAGE, values: { ...s.values, newField: "x" }, parents: s.heads.map((x) => x.id) });
  assert.ok(saved.ok, saved.error);
  const json = JSON.parse(h.answers().at(-1).body.split("\n").at(-2));
  assert.equal(json.values.hours, 0, "the removed field's answer is kept in the record");
  assert.equal(json.values.newField, "x");
});

test("invalid answers, unknown fields, wrong page and a non-selected note fail clearly", async () => {
  const h = await ready();
  for (const bad of [{ decision: "Other" }, { ceiling: -4 }, { ceiling: 1.234 }, { appeal: 6 }, { visited: "2026-13-40" },
                     { checks: ["Septic", "Septic"] }, { nope: 1 }]) {
    const r = await h.send({ action: "save", page: PAGE, values: { ...values, ...bad }, parents: [] });
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
  assert.equal((await h.send({ action: "load", page: "elsewhere" })).ok, false);
  h.select("9".repeat(32));
  assert.equal((await h.send({ action: "load", page: PAGE })).ok, false);
  assert.equal(h.answers().length, 0);
});

test("drafts are kept per page on this device and cleared by a save", async () => {
  const h = await ready();
  await h.send({ action: "draft", page: PAGE, values: { ...values, decision: "No" }, parents: [] });
  let s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.draft.values.decision, "No");
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.draft, null);
});

test("a failed read-back is reported and nothing is overwritten; overlapping saves are serialised", async () => {
  const h = await ready();
  const post = h.api.data.post;
  h.api.data.post = async (p, q, obj) => (p[0] === "notes" ? post(p, q, { ...obj, body: obj.body + "\ntruncated" }) : post(p, q, obj));
  assert.equal((await h.send({ action: "save", page: PAGE, values, parents: [] })).ok, false);
  h.api.data.post = post;
  const h2 = await ready();
  const rs = await Promise.all([h2.send({ action: "save", page: PAGE, values, parents: [] }),
                                h2.send({ action: "save", page: PAGE, values, parents: [] })]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.equal(h2.answers().length, 1);
});

test("answers from duplicate answer notebooks (created offline on two devices) are all found", async () => {
  const h = await ready();
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  const first = h.answers()[0];
  h.folders.push({ id: "c".repeat(32), title: "Interactive Pages answers" });
  h.notes.push({ ...first, id: "b".repeat(32), parent_id: "c".repeat(32),
                 body: first.body.replace('"decision":"Maybe"', '"decision":"No"') });
  const s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.heads.length, 2);
});

test("saves go to the answers notebook inside the page's own top-level notebook; others are still read", async () => {
  const h = await ready();
  h.folders.push({ id: "0".repeat(31) + "9", title: "Interactive Pages answers", parent_id: "" });
  const sub = { id: "e".repeat(32), title: "Interactive Pages answers", parent_id: h.source.parent_id };
  h.folders.push(sub);
  await h.send({ action: "save", page: PAGE, values, parents: [] });
  assert.equal(h.answers()[0].parent_id, sub.id);
  const old = { ...h.answers()[0], id: "d".repeat(32), parent_id: "0".repeat(31) + "9",
                body: h.answers()[0].body.replace('"decision":"Maybe"', '"decision":"No"'), title: h.answers()[0].title + "x" };
  h.notes.push(old);
  const s = (await h.send({ action: "load", page: PAGE })).state;
  assert.equal(s.heads.length, 2);
});

const ACTION_PAGE = "```interactive\nid: card\ntitle: A home\ntabs:\n  - title: Overview\n    fields:\n" +
  "      - {id: move, type: action, label: Stage, options: ['Next: Research', Not for me]}\n" +
  "      - {id: rating, type: rating, label: Rating}\n```\n";

test("action fields: a press is saved, never shown or merged, cleared by the next save, and silent when options change", async () => {
  const h = fake(ACTION_PAGE);
  await h.init();
  const r1 = await h.send({ action: "save", page: "card", values: { move: "Next: Research", rating: 3 }, parents: [] });
  assert.ok(r1.ok, r1.error);
  assert.equal(r1.state.values.move, null, "a press is an event: the form never holds it");
  assert.equal(r1.state.values.rating, 3);
  assert.match(h.answers()[0].body, /"move":"Next: Research"/);
  const r2 = await h.send({ action: "save", page: "card", values: { move: null, rating: 4 }, parents: r1.state.heads.map((x) => x.id) });
  assert.ok(r2.ok, r2.error);
  assert.match(h.answers()[1].body, /"move":null/);
  // the card moves on and its buttons change: the old press is neither "dropped" nor a conflict
  h.source.body = ACTION_PAGE.replace("Next: Research", "Next: Visit");
  await h.send({ action: "save", page: "card", values: { move: "Next: Visit", rating: 4 }, parents: r2.state.heads.map((x) => x.id) });
  const s = (await h.send({ action: "load", page: "card" })).state;
  assert.deepEqual(s.dropped, []);
  assert.equal(s.values.move, null);
  // two offline presses on two devices: no conflict to reconcile for the action field
  const base = s.heads.map((x) => x.id);
  await h.send({ action: "save", page: "card", values: { move: "Not for me", rating: 4 }, parents: base });
  const t = h.answers().at(-1);
  t.title = t.title.replace(/.$/, "x");
  await h.send({ action: "save", page: "card", values: { move: "Next: Visit", rating: 4 }, parents: base }).catch(() => null);
  const both = (await h.send({ action: "load", page: "card" })).state;
  assert.ok(!both.conflicts.some((c) => c.field === "move"));
});

test("action fields are checked when the page is parsed", async () => {
  for (const bad of ["options: []", "options: [a, b, c, d, e, f, g]", "options: [Go], value: Go"]) {
    const h = fake(ACTION_PAGE.replace("options: ['Next: Research', Not for me]", bad));
    await h.init();
    const r = await h.send({ action: "load", page: "card" });
    assert.ok(!r.ok, bad);
  }
});
