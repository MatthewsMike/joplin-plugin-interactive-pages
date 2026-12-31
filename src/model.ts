// Page format (version 1) and answer validation. Shared by the renderer, the viewer and the plugin.
import { parseDocument } from "yaml";

export const PLUGIN_ID = "io.github.matthewsmike.interactivepages";
export const SCRIPT_ID = PLUGIN_ID + ".render";
export const FENCE = "interactive";
export const SNAPSHOT_FORMAT = 2;

export type Value = string | number | boolean | string[] | null;
export type Answers = Record<string, Value>;
export type Tone = "" | "good" | "warn" | "bad" | "info";
export const FIELD_TYPES = [
  "text", "number", "currency", "rating", "radio", "select", "checkbox", "checklist", "date", "action",
] as const;
/** Buttons that save as soon as one is pressed. The saved value records the press (an event, not a setting):
 *  it never shows as selected, never counts as an unsaved change or a conflict, and the next save clears it. */
export const isAction = (f: { type: FieldType }): boolean => f.type === "action";
export type FieldType = (typeof FIELD_TYPES)[number];

export interface Field {
  id: string;
  type: FieldType;
  label: string;
  hint: string;
  options: string[];
  min: number | null;
  max: number | null;
  placeholder: string;
  value: Value;
}
export interface Fact { label: string; value: string; tone: Tone; hint: string }
export interface Bar { label: string; value: number; max: number; tone: Tone; note: string; image: string; link: string }
export interface Detail { title: string; body: string; open: boolean }
export interface Tab {
  title: string;
  facts: Fact[];
  bars: Bar[];
  markdown: string;
  details: Detail[];
  fields: Field[];
}
export interface Slide { src: string; caption: string }
export interface Page {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  score: number | null;
  scoreLabel: string;
  images: Slide[];
  updated: string;
  tabs: Tab[];
  notes: Field | null;     // an always-visible notes box below the tabs
}

export const LIMITS = { notes: 20000, images: 30, page: 64000, tabs: 12, fieldsPerTab: 40, fields: 100, options: 30, rows: 40, text: 4000 };

export class PageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageError";
  }
}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PageError(message);
}
export function isDict(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function scalarText(x: unknown): string | null {
  if (typeof x === "string") return x;
  if (typeof x === "number" && Number.isFinite(x)) return String(x);
  if (typeof x === "boolean") return x ? "Yes" : "No";
  return null;
}
function text(x: unknown, where: string, max = 160, required = true): string {
  if (x === undefined || x === null || x === "") {
    check(!required, where + " is required.");
    return "";
  }
  const s = scalarText(x);
  check(s !== null && s.length <= max, where + " must be text of at most " + max + " characters.");
  return s;
}
function num(x: unknown, where: string): number | null {
  if (x === undefined || x === null) return null;
  check(typeof x === "number" && Number.isFinite(x), where + " must be a number.");
  return x;
}
export function isId(x: unknown): x is string {
  return typeof x === "string" && x.length <= 64 && /^[A-Za-z][A-Za-z0-9_-]*$/.test(x) && !(x in Object.prototype);
}
function tone(x: unknown, where: string): Tone {
  if (x === undefined || x === null || x === "") return "";
  check(x === "good" || x === "warn" || x === "bad" || x === "info", where + ": tone is good, warn, bad or info.");
  return x;
}
function list(x: unknown, where: string, max: number): unknown[] {
  if (x === undefined || x === null) return [];
  check(Array.isArray(x) && x.length <= max, where + " must be a list of at most " + max + " items.");
  return x;
}
/** A label/value map, or a list of objects. Maps keep YAML order. */
function entries(x: unknown, where: string): unknown[] {
  if (x === undefined || x === null) return [];
  if (isDict(x)) {
    const keys = Object.keys(x);
    check(keys.length <= LIMITS.rows, where + " has more than " + LIMITS.rows + " entries.");
    return keys.map((k) => ({ __label: k, __value: x[k] }));
  }
  return list(x, where, LIMITS.rows);
}

function fact(e: unknown, where: string): Fact {
  if (isDict(e) && "__label" in e) {
    const v = e.__value;
    if (isDict(v))
      return { label: text(e.__label, where), value: text(v.value, where + " value", 400), tone: tone(v.tone, where),
               hint: text(v.hint, where + " hint", 400, false) };
    return { label: text(e.__label, where), value: text(v, where + " value", 400), tone: "", hint: "" };
  }
  check(isDict(e), where + " must be label: value or {label, value}.");
  return { label: text(e.label, where + " label"), value: text(e.value, where + " value", 400), tone: tone(e.tone, where),
           hint: text(e.hint, where + " hint", 400, false) };
}
function bar(e: unknown, where: string): Bar {
  let label: unknown, value: unknown, max: unknown, t: unknown, note: unknown, image: unknown, link: unknown;
  if (isDict(e) && "__label" in e) {
    label = e.__label;
    if (isDict(e.__value)) ({ value, max, tone: t, note, image, link } = e.__value);
    else value = e.__value;
  } else {
    check(isDict(e), where + " must be label: number or {label, value}.");
    ({ label, value, max, tone: t, note, image, link } = e);
  }
  const m = num(max, where + " max") ?? 100;
  const v = num(value, where + " value");
  check(m > 0 && v !== null && v >= 0 && v <= m, where + ": value must be between 0 and max (" + m + ").");
  return { label: text(label, where + " label"), value: v, max: m, tone: tone(t, where), note: text(note, where + " note", 300, false),
           image: text(image, where + " image", 500, false), link: text(link, where + " link", 500, false) };
}
function detail(e: unknown, where: string): Detail {
  if (isDict(e) && "__label" in e) return { title: text(e.__label, where), body: text(e.__value, where, LIMITS.text), open: false };
  check(isDict(e), where + " must be title: text or {title, body}.");
  return { title: text(e.title, where + " title"), body: text(e.body, where + " body", LIMITS.text),
           open: e.open === true };
}

export function validValue(f: Field, v: unknown): v is Value {
  if (v === null) return true;
  switch (f.type) {
    case "text":
      return typeof v === "string" && v.length <= (f.max ?? LIMITS.text);
    case "number":
    case "currency":
      return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12 &&
        (f.min === null || v >= f.min) && (f.max === null || v <= f.max) &&
        (f.type !== "currency" || (v >= 0 && Math.round(v * 100) / 100 === v));
    case "rating":
      return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= (f.max ?? 5);
    case "radio":
    case "select":
    case "action":
      return typeof v === "string" && f.options.includes(v);
    case "checkbox":
      return typeof v === "boolean";
    case "checklist":
      return Array.isArray(v) && v.every((x) => typeof x === "string" && f.options.includes(x)) &&
        new Set(v).size === v.length;
    case "date":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
  }
}

function field(a: unknown, where: string): Field {
  check(isDict(a), where + " must be a field object.");
  check(isId(a.id), where + ": id must start with a letter and use letters, digits, - or _ (max 64).");
  const id = a.id;
  const type = a.type ?? "text";
  check(typeof type === "string" && (FIELD_TYPES as readonly string[]).includes(type),
        "Field " + id + ": type must be one of " + FIELD_TYPES.join(", ") + ".");
  const options = list(a.options, "Field " + id + " options", LIMITS.options).map((o) => text(o, "Field " + id + " option", 80));
  if (type === "radio" || type === "select" || type === "checklist" || type === "action")
    check(options.length >= (type === "checklist" || type === "action" ? 1 : 2) && new Set(options).size === options.length,
          "Field " + id + ": give unique options.");
  if (type === "action") check(options.length <= 6, "Field " + id + ": an action field has at most 6 buttons.");
  const f: Field = {
    id, type: type as FieldType,
    label: text(a.label, "Field " + id + " label", 200),
    hint: text(a.hint, "Field " + id + " hint", 400, false),
    options,
    min: num(a.min, "Field " + id + " min"),
    max: num(a.max, "Field " + id + " max"),
    placeholder: text(a.placeholder, "Field " + id + " placeholder", 120, false),
    value: null,
  };
  if (f.type === "text") check(f.max === null || (Number.isInteger(f.max) && f.max >= 1 && f.max <= LIMITS.notes), "Field " + id + ": text max is 1-" + LIMITS.notes + " characters.");
  if (f.type === "rating") check(f.max === null || (Number.isInteger(f.max) && f.max >= 2 && f.max <= 10), "Field " + id + ": rating max is 2-10.");
  const v = a.value === undefined ? null : a.value;
  check(f.type !== "action" || v === null, "Field " + id + ": an action field has no default value.");
  check(validValue(f, v), "Field " + id + ": the default value does not fit its type.");
  return { ...f, value: v as Value };
}

/** Parse and validate the YAML inside an ```interactive fence. Throws PageError with a readable message. */
export function parsePage(raw: string): Page {
  check(raw.length <= LIMITS.page, "The page is longer than " + LIMITS.page.toLocaleString("en") + " characters.");
  const doc = parseDocument(raw, { schema: "core", uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length) throw new PageError("YAML: " + doc.errors[0]!.message.split("\n")[0]);
  const p: unknown = doc.toJS({ maxAliasCount: 0 });
  check(isDict(p), "The block must be a YAML map with id, title and tabs.");
  check(isId(p.id), "id must start with a letter and use letters, digits, - or _ (max 64).");
  const seen = new Set<string>();
  const tabs = list(p.tabs, "tabs", LIMITS.tabs).map((t, i): Tab => {
    const where = "Tab " + (i + 1);
    check(isDict(t), where + " must be a map.");
    const fields = list(t.fields, where + " fields", LIMITS.fieldsPerTab).map((a, j) => {
      const f = field(a, where + " field " + (j + 1));
      check(!seen.has(f.id), "Field id " + f.id + " is used twice.");
      seen.add(f.id);
      return f;
    });
    return {
      title: text(t.title, where + " title", 48),
      facts: entries(t.facts, where + " facts").map((e, j) => fact(e, where + " fact " + (j + 1))),
      bars: entries(t.bars, where + " bars").map((e, j) => bar(e, where + " bar " + (j + 1))),
      markdown: text(t.markdown, where + " markdown", LIMITS.text * 4, false),
      details: entries(t.details, where + " details").map((e, j) => detail(e, where + " detail " + (j + 1))),
      fields,
    };
  });
  check(tabs.length > 0, "Add at least one tab.");
  let notes: Field | null = null;
  if (p.notes !== undefined && p.notes !== null && p.notes !== false) {
    const n = typeof p.notes === "string" ? { label: p.notes } : p.notes === true ? {} : p.notes;
    check(isDict(n), "notes is a label, true, or {id, label, placeholder, hint}.");
    notes = field({ id: "notes", label: "Notes", max: LIMITS.notes, ...n, type: "text" }, "notes");
    check(!seen.has(notes.id), "Field id " + notes.id + " is used twice (the notes box uses \"notes\" unless you give it an id).");
    seen.add(notes.id);
  }
  check(seen.size <= LIMITS.fields, "A page can have at most " + LIMITS.fields + " fields.");
  const images: Slide[] = [];
  if (p.image !== undefined && p.image !== null && p.image !== "") images.push({ src: text(p.image, "image", 500), caption: "" });
  list(p.images, "images", LIMITS.images).forEach((x, i) => {
    const where = "Image " + (i + 1);
    if (isDict(x)) images.push({ src: text(x.src, where + " src", 500), caption: text(x.caption, where + " caption", 200, false) });
    else images.push({ src: text(x, where, 500), caption: "" });
  });
  check(images.length <= LIMITS.images, "A page can show at most " + LIMITS.images + " images.");
  const score = num(p.score, "score");
  check(score === null || (score >= 0 && score <= 100), "score must be 0-100.");
  return {
    id: p.id,
    title: text(p.title, "title", 200),
    subtitle: text(p.subtitle, "subtitle", 300, false),
    badge: text(p.badge, "badge", 60, false),
    score,
    scoreLabel: text(p.score_label, "score_label", 40, false),
    images,
    notes,
    updated: text(p.updated, "updated", 60, false),
    tabs,
  };
}

export const allFields = (p: Page): Field[] => [...p.tabs.flatMap((t) => t.fields), ...(p.notes ? [p.notes] : [])];

/** What the viewer and the plugin need to agree on: the page id and its fields. */
export interface Form { page: string; fields: Field[] }
export const formOf = (p: Page): Form => ({ page: p.id, fields: allFields(p) });

/**
 * Keep the answers that fit the current form. Values for fields that no longer exist are returned
 * separately so a later save can carry them forward (a field removed and re-added keeps its answer).
 */
export function fitAnswers(form: Form, values: unknown): { fit: Answers; other: Answers; dropped: string[] } {
  const fit: Answers = {}, other: Answers = {}, dropped: string[] = [];
  const byId = new Map(form.fields.map((f) => [f.id, f]));
  if (!isDict(values)) return { fit, other, dropped };
  for (const [k, v] of Object.entries(values)) {
    if (!isId(k)) continue;
    const f = byId.get(k);
    if (!f) {
      if (isPlainValue(v)) other[k] = v;
    } else if (isAction(f)) continue;        // a past press: never carried into the form, never "dropped"
    else if (validValue(f, v)) fit[k] = v;
    else dropped.push(k);
  }
  return { fit, other, dropped };
}
function isPlainValue(v: unknown): v is Value {
  return v === null || typeof v === "string" || typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v)) || (Array.isArray(v) && v.every((x) => typeof x === "string"));
}

export function showValue(f: Field | undefined, v: Value | undefined): string {
  if (v === null || v === undefined || (Array.isArray(v) && !v.length)) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.join(", ");
  if (f?.type === "currency" && typeof v === "number")
    return "$" + v.toLocaleString("en-CA", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  if (f?.type === "rating" && typeof v === "number") return v + " of " + (f.max ?? 5);
  return String(v);
}

/** Find every ```interactive fence in a note body: [{raw, start}] in document order. */
export function findFences(body: string): string[] {
  const out: string[] = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = /^(`{3,}|~{3,})\s*interactive\s*$/.exec(lines[i]!);
    if (!open) continue;
    const fence = open[1]!;
    const buf: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const close = lines[j]!.trimEnd();
      if (close.startsWith(fence[0]!) && /^(`{3,}|~{3,})$/.test(close) && close.length >= fence.length && close[0] === fence[0]) break;
      buf.push(lines[j]!);
    }
    out.push(buf.join("\n") + "\n");
    i = j;
  }
  return out;
}
