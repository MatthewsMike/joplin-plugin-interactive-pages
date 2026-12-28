const { test } = require("node:test");
const assert = require("node:assert/strict");
const { example, render } = require("./harness.cjs");

test("renders a static, readable page with the source kept for the rich text editor", () => {
  const html = render();
  assert.match(html, /class="joplin-editable ip-page"/);
  assert.match(html, /<pre class="joplin-source" data-joplin-language="interactive"/);
  assert.match(html, /<h3 class="ip-panel-title">Costs<\/h3>/);
  assert.match(html, /<strong>workshop<\/strong>/, "Markdown in details");
  assert.match(html, /<table>/, "Markdown tables in a tab");
  assert.match(html, /href="https:\/\/example.com\/listing\/12"/);
  assert.match(html, /role="meter"[^>]*aria-valuenow="40"/);
  assert.match(html, /data-ip-script="test.script"/);
  const form = JSON.parse(html.match(/data-ip-form="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.equal(form.page, "woodland-12");
  assert.equal(form.fields.length, 11);
  assert.match(html, /<section class="ip-notes">/);
  assert.match(html, /class="ip-static-note"[^>]*><strong>Preview only\.<\/strong>/, "explains where the page works");
  assert.equal(form.fields.at(-1).id, "notes");
});

test("text is escaped; raw HTML in page text never reaches the output", () => {
  const html = render(example.replace("Truro, NS", "<img src=x onerror=alert(1)>").replace("title: 12 Woodland Road", 'title: "<script>x</script>"'));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<script>x"));
});

test("errors are shown with the source; other fences are untouched; nesting is refused", () => {
  const bad = render("```interactive\nid: 1bad\ntabs: []\n```\n");
  assert.match(bad, /Interactive page not shown: <\/strong>id must start with a letter/);
  assert.match(render("```js\nlet a = 1\n```\n"), /language-js/);
  const dup = render("```interactive\nid: a\ntitle: A\ntabs:\n  - title: T\n    fields:\n      - {id: x, label: X}\n      - {id: x, label: Y}\n```\n");
  assert.match(dup, /used twice/);
  const yamlErr = render("```interactive\nid: a\ntitle: [unclosed\n```\n");
  assert.match(yamlErr, /YAML/);
  const nested = render("```interactive\nid: a\ntitle: A\ntabs:\n  - title: T\n    markdown: |\n      ````interactive\n      id: b\n      ````\n```\n");
  assert.match(nested, /cannot contain another/);
});

test("bars can carry a small thumbnail and a link, both through the note's Markdown renderer", () => {
  const md = "```interactive\nid: homes\ntitle: Homes\ntabs:\n  - title: Homes\n    bars:\n      \"12 *Main* St\": {value: 80, image: \":/" + "a".repeat(32) +
    "\", link: \":/" + "b".repeat(32) + "\", note: ok}\n      Plain: 40\n```\n";
  const html = render(md);
  assert.match(html, /class="ip-bar ip-has-thumb"/);
  assert.match(html, /<div class="ip-thumb"><a href=":\/b{32}"><img src=":\/a{32}" alt=""><\/a><\/div>/);
  assert.match(html, /<a href=":\/b{32}">12 \*Main\* St<\/a>/, "label is a link; Markdown in the label is not interpreted");
  assert.equal((html.match(/ip-has-thumb/g) || []).length, 1, "a bar without an image has no thumbnail");
});
