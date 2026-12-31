// Page -> static HTML. The page is fully readable without JavaScript (print, export, rich text editor,
// read-only viewers): every tab is shown in order and the form shows its defaults, disabled.
// viewer.ts then enhances it into tabs and live controls.
import { formOf, showValue, type Bar, type Fact, type Field, type Page } from "./model";

export type Markdown = (src: string, inline: boolean) => string;

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]!);

function tag(name: string, attrs: Record<string, string | number | boolean | null | undefined>, inner = ""): string {
  let a = "";
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    a += v === true ? " " + k : " " + k + '="' + esc(String(v)) + '"';
  }
  return "<" + name + a + ">" + inner + "</" + name + ">";
}

function facts(list: Fact[], md: Markdown): string {
  if (!list.length) return "";
  return tag("div", { class: "ip-grid" }, list.map((f) =>
    tag("div", { class: "ip-stat" + (f.tone ? " ip-tone-" + f.tone : ""), title: f.hint || null },
      tag("small", {}, esc(f.label)) + tag("strong", {}, md(f.value, true)) +
      (f.hint ? tag("span", { class: "ip-hint" }, md(f.hint, true)) : ""))).join(""));
}

// Image sources and links go through the note's own Markdown renderer, so Joplin resources (:/id) and Joplin's
// link handling and sanitising apply exactly as elsewhere in the note.
const mdUrl = (x: string) => x.replace(/[()\s]/g, encodeURIComponent);
const mdText = (x: string) => x.replace(/[\\`*_{}[\]()#+\-.!|<>~&]/g, (c) => "\\" + c);

function bars(list: Bar[], md: Markdown): string {
  if (!list.length) return "";
  return tag("div", { class: "ip-bars" }, list.map((b) => {
    const pct = Math.round((b.value / b.max) * 1000) / 10;
    const label = b.link ? md("[" + mdText(b.label) + "](" + mdUrl(b.link) + ")", true) : esc(b.label);
    let thumb = b.image ? md("![](" + mdUrl(b.image) + ")", true) : "";
    if (thumb && b.link) thumb = md("[![](" + mdUrl(b.image) + ")](" + mdUrl(b.link) + ")", true);
    return tag("div", { class: "ip-bar" + (b.tone ? " ip-tone-" + b.tone : "") + (b.image ? " ip-has-thumb" : "") },
      (thumb ? tag("div", { class: "ip-thumb" }, thumb) : "") +
      tag("div", { class: "ip-bar-head" }, tag("span", {}, label) +
        tag("span", { class: "ip-bar-num" }, esc(trim(b.value) + (b.max === 100 ? "" : " / " + trim(b.max))))) +
      tag("div", { class: "ip-track", role: "meter", "aria-label": b.label, "aria-valuemin": 0, "aria-valuemax": b.max,
                   "aria-valuenow": b.value }, tag("span", { style: "width:" + pct + "%" })) +
      (b.note ? tag("div", { class: "ip-bar-note" }, esc(b.note)) : ""));
  }).join(""));
}
const trim = (n: number): string => (Math.round(n * 10) / 10).toString();

function control(f: Field): string {
  const id = "ip-" + f.id;
  switch (f.type) {
    case "radio":
    case "rating": {
      const choices: (string | number)[] = f.type === "rating"
        ? Array.from({ length: f.max ?? 5 }, (_, i) => i + 1) : f.options;
      return tag("div", { class: "ip-choices", role: "group", "aria-labelledby": id + "-l" }, choices.map((c) =>
        tag("button", { type: "button", "data-v": JSON.stringify(c), "aria-pressed": String(c === f.value) },
          esc(typeof c === "number" ? c + " ★" : c))).join(""));
    }
    case "action":
      return tag("div", { class: "ip-actions", role: "group", "aria-labelledby": id + "-l" }, f.options.map((o) =>
        tag("button", { type: "button", class: "ip-action", "data-v": o }, esc(o))).join(""));
    case "checklist":
      return tag("div", { class: "ip-checks", role: "group", "aria-labelledby": id + "-l" }, f.options.map((o) =>
        tag("label", {}, tag("input", { type: "checkbox", "data-v": o,
          checked: Array.isArray(f.value) && f.value.includes(o) }) + " " + esc(o))).join(""));
    case "checkbox":
      return tag("label", { class: "ip-check" }, tag("input", { type: "checkbox", id, checked: f.value === true }) +
        " " + esc(f.placeholder || "Yes"));
    case "select":
      return tag("select", { id }, tag("option", { value: "" }, "Choose…") + f.options.map((o) =>
        tag("option", { value: o, selected: o === f.value }, esc(o))).join(""));
    case "text":
      return tag("textarea", { id, rows: 3, maxlength: f.max ?? 4000, placeholder: f.placeholder || null },
        esc(typeof f.value === "string" ? f.value : ""));
    case "date":
      return tag("input", { id, type: "date", value: typeof f.value === "string" ? f.value : null });
    default:
      return tag("input", { id, type: "number", inputmode: "decimal", step: f.type === "currency" ? "0.01" : "any",
        min: f.min ?? (f.type === "currency" ? 0 : null), max: f.max, placeholder: f.placeholder || null,
        value: typeof f.value === "number" ? f.value : null });
  }
}

function fieldHtml(f: Field, md: Markdown): string {
  return tag("div", { class: "ip-field", "data-field": f.id, "data-type": f.type },
    tag("div", { class: "ip-label", id: "ip-" + f.id + "-l" },
      tag(["radio", "rating", "checklist", "action"].includes(f.type) ? "span" : "label",
        ["radio", "rating", "checklist", "action"].includes(f.type) ? {} : { for: "ip-" + f.id }, esc(f.label))) +
    (f.hint ? tag("div", { class: "ip-hint" }, md(f.hint, true)) : "") +
    control(f) +
    (f.type === "action" ? "" : tag("div", { class: "ip-static-answer" }, "Answer: " + esc(showValue(f, f.value)))));
}

/** The rendered page. `raw` is the original YAML, kept for Joplin's rich text editor round trip. */
export function pageHtml(page: Page, raw: string, md: Markdown, scriptId: string): string {
  const top =
    tag("div", { class: "ip-lead" },
      (page.badge ? tag("span", { class: "ip-badge" }, esc(page.badge)) : "") +
      tag("div", { class: "ip-title" }, esc(page.title)) +
      (page.subtitle ? tag("div", { class: "ip-sub" }, md(page.subtitle, true)) : "") +
      (page.updated ? tag("div", { class: "ip-updated" }, "Updated " + esc(page.updated)) : "")) +
    (page.score !== null
      ? tag("div", { class: "ip-ring", style: "--fill:" + page.score + "%", role: "img",
                     "aria-label": (page.scoreLabel || "Score") + " " + page.score + " out of 100" },
          tag("strong", {}, esc(trim(page.score))) + (page.scoreLabel ? tag("small", {}, esc(page.scoreLabel)) : ""))
      : "");
  // Slideshow: a scroll-snap strip that already swipes without JavaScript; viewer.ts adds arrows, dots and keys.
  const src = (x: string) => x.replace(/[()\s]/g, encodeURIComponent);
  const hero = page.images.length
    ? tag("div", { class: "ip-gallery" + (page.images.length > 1 ? " ip-multi" : ""), role: "region",
                   "aria-roledescription": "carousel", "aria-label": "Images (" + page.images.length + ")" },
        tag("div", { class: "ip-slides", tabindex: 0 }, page.images.map((im, i) =>
          tag("figure", { class: "ip-slide", "aria-label": (i + 1) + " of " + page.images.length },
            md("![" + im.caption.replace(/[[\]]/g, "") + "](" + src(im.src) + ")", true) +
            (im.caption ? tag("figcaption", {}, md(im.caption, true)) : ""))).join("")))
    : "";
  const tabs = page.tabs.length > 1
    ? tag("div", { class: "ip-tabs", role: "tablist" }, page.tabs.map((t, i) =>
        tag("button", { type: "button", role: "tab", id: "ip-tab-" + page.id + "-" + i, "aria-selected": String(i === 0),
                        "aria-controls": "ip-panel-" + page.id + "-" + i, tabindex: i === 0 ? 0 : -1 }, esc(t.title))).join(""))
    : "";
  const panels = page.tabs.map((t, i) =>
    tag("section", { class: "ip-panel", role: page.tabs.length > 1 ? "tabpanel" : null, id: "ip-panel-" + page.id + "-" + i,
                     "aria-labelledby": page.tabs.length > 1 ? "ip-tab-" + page.id + "-" + i : null },
      tag("h3", { class: "ip-panel-title" }, esc(t.title)) +
      facts(t.facts, md) + bars(t.bars, md) +
      (t.markdown ? tag("div", { class: "ip-md" }, md(t.markdown, false)) : "") +
      t.details.map((d) => tag("details", { open: d.open }, tag("summary", {}, esc(d.title)) +
        tag("div", { class: "ip-md" }, md(d.body, false)))).join("") +
      (t.fields.length ? tag("fieldset", { class: "ip-controls", disabled: true },
        tag("legend", { class: "ip-legend" }, "Your answers") + t.fields.map((f) => fieldHtml(f, md)).join("")) : ""))).join("");
  const form = formOf(page);
  const footer = form.fields.length
    ? tag("div", { class: "ip-footer" },
        tag("div", { class: "ip-info", role: "status" }, "Answers load in Joplin's Markdown viewer with the Interactive Pages plugin.") +
        tag("button", { type: "button", class: "ip-save", disabled: true }, "Save answers"))
    : "";
  const shell = tag("div", { class: "ip-shell", "data-ip-form": JSON.stringify(form), "data-ip-script": scriptId },
    tag("div", { class: "ip-top" }, top) +
    // Shown wherever the page's script doesn't run (the Rich Text editor, exports, other apps); viewer.ts removes it.
    tag("div", { class: "ip-static-note", role: "note" },
      tag("strong", {}, "Preview only.") + " Typing, saving and links work in Joplin's Markdown viewer. In the Rich " +
      "Text editor, switch to the Markdown editor (the editor toggle at the top right), then press Ctrl+L " +
      "(\u2318L on a Mac) until the viewer shows.") +
    hero + tabs + tag("div", { class: "ip-panels" }, panels) +
    (page.notes ? tag("section", { class: "ip-notes" }, tag("fieldset", { class: "ip-controls", disabled: true },
      fieldHtml(page.notes, md))) : "") +
    tag("div", { class: "ip-review", hidden: true }) + footer);
  return tag("div", { class: "joplin-editable ip-page" },
    tag("pre", { class: "joplin-source", "data-joplin-language": "interactive",
                 "data-joplin-source-open": "```interactive\n", "data-joplin-source-close": "```" }, esc(raw)) + shell) + "\n";
}

export function errorHtml(message: string, raw: string): string {
  return tag("div", { class: "joplin-editable ip-page ip-invalid" },
    tag("pre", { class: "joplin-source", "data-joplin-language": "interactive",
                 "data-joplin-source-open": "```interactive\n", "data-joplin-source-close": "```" }, esc(raw)) +
    tag("div", { class: "ip-error" }, tag("strong", {}, "Interactive page not shown: ") + esc(message)) +
    tag("pre", { class: "ip-raw" }, esc(raw))) + "\n";
}
