// Answers live in append-only "snapshot" notes in one notebook (default "Interactive Pages answers").
// A save never edits or deletes a note, so sync can never lose an answer: two devices saving offline
// simply produce two snapshots (two "heads"), which the viewer asks you to reconcile field by field.
import {
  check, findFences, fitAnswers, formOf, isAction, isDict, isId, PageError, parsePage, showValue, SNAPSHOT_FORMAT, validValue,
  type Answers, type Field, type Form, type Value,
} from "./model";

export interface NoteRow {
  id: string;
  parent_id: string;
  title: string;
  body: string;
  is_conflict?: number;
  deleted_time?: number;
  encryption_applied?: number;
}
export interface ListRow { id: string; title: string; deleted_time?: number; is_conflict?: number }
export interface Draft { values: Answers; parents: string[]; at: string }

export interface Store {
  selected(): Promise<NoteRow | null>;
  /** Notebooks with this title; when `near` (a notebook id) is given, ones inside the same top-level notebook come first. */
  folders(title: string, near?: string): Promise<string[]>;
  createFolder(title: string): Promise<string>;
  list(folderId: string): Promise<ListRow[]>;
  read(id: string): Promise<NoteRow | null>;
  create(note: { parent_id: string; title: string; body: string }): Promise<string>;
  getDraft(key: string): Promise<Draft | null>;
  setDraft(key: string, draft: Draft | null): Promise<void>;
  answersNotebook(): Promise<string>;
  now(): string;
}

export interface Snapshot { id: string; at: string; parents: string[]; values: Answers }
export interface Conflict { field: string; label: string; choices: { head: string; at: string; value: Value; shown: string }[] }
export interface State {
  source: string;
  page: string;
  form: Form;
  heads: { id: string; at: string }[];
  values: Answers;
  conflicts: Conflict[];
  missing: number;        // parents named by a snapshot but not found (still syncing, deleted or moved)
  unreadable: number;     // snapshot notes that could not be read
  dropped: string[];      // saved answers that no longer fit their field (type or options changed)
  draft: Draft | null;
  saved?: string;
}
export type Reply = { ok: true; state?: State } | { ok: false; error: string; stale?: boolean; state?: State };

const NOTE_ID = /^[0-9a-f]{32}$/;
const prefix = (source: string, page: string) => "IP " + source + " " + page + " ";
const draftKey = (source: string, page: string) => source + ":" + page;

function usable(n: NoteRow | null): asserts n is NoteRow {
  check(n && NOTE_ID.test(n.id) && !n.deleted_time && !n.is_conflict && !n.encryption_applied,
        "Open the note in the main editor (not in the trash, conflicts or still encrypted).");
}

/** Find the page in the selected note. The viewer names it by id; the note is the source of truth. */
function pageIn(note: NoteRow, pageId: unknown): Form {
  check(isId(pageId), "Invalid request.");
  for (const raw of findFences(note.body)) {
    try {
      const p = parsePage(raw);
      if (p.id === pageId) return formOf(p);
    } catch {
      /* another block with errors: ignore it here */
    }
  }
  throw new PageError("This page is not in the selected note. Select the note that holds it and try again.");
}

export function parseSnapshot(n: NoteRow, source: string, page: string): Snapshot | null {
  const m = /```json\n(\{[^\n]*\})\n```\s*$/.exec(n.body.replace(/\r\n?/g, "\n"));
  if (!m) return null;
  let d: unknown;
  try {
    d = JSON.parse(m[1]!);
  } catch {
    return null;
  }
  if (!isDict(d) || d.format !== SNAPSHOT_FORMAT || d.source !== source || d.page !== page || typeof d.at !== "string" ||
      !Array.isArray(d.parents) || !d.parents.every((p) => typeof p === "string" && NOTE_ID.test(p)) || !isDict(d.values))
    return null;
  return { id: n.id, at: d.at, parents: d.parents as string[], values: d.values as Answers };
}

/** Heads: snapshots no other snapshot names as a parent. Missing parents are reported, never fatal. */
export function heads(all: Snapshot[]): { heads: Snapshot[]; missing: number } {
  const ids = new Set(all.map((s) => s.id));
  const named = new Set(all.flatMap((s) => s.parents));
  const missing = [...named].filter((p) => !ids.has(p)).length;
  return { heads: all.filter((s) => !named.has(s.id)).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), missing };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function merge(form: Form, tips: Snapshot[]): { values: Answers; other: Answers; conflicts: Conflict[]; dropped: string[] } {
  const fitted = tips.map((t) => ({ t, ...fitAnswers(form, t.values) }));
  const values: Answers = Object.fromEntries(form.fields.map((f) => [f.id, f.value]));
  const other: Answers = {};
  const dropped = new Set<string>();
  for (const x of fitted) {                     // oldest first, so the newest wins for carried values
    Object.assign(other, x.other);
    x.dropped.forEach((d) => dropped.add(d));
  }
  const conflicts: Conflict[] = [];
  for (const f of form.fields) {
    if (isAction(f)) continue;                  // presses are events: nothing to merge or reconcile
    const have = fitted.filter((x) => f.id in x.fit);
    if (!have.length) continue;
    const latest = have[have.length - 1]!;
    values[f.id] = latest.fit[f.id]!;
    const distinct = have.filter((x, i) => have.findIndex((y) => same(y.fit[f.id], x.fit[f.id])) === i);
    if (fitted.length > 1 && (distinct.length > 1 || have.length < fitted.length))
      conflicts.push({ field: f.id, label: f.label, choices: fitted.map((x) => ({
        head: x.t.id, at: x.t.at, value: x.fit[f.id] ?? null, shown: showValue(f, x.fit[f.id] ?? null) })) });
  }
  return { values, other, conflicts: conflicts.filter((c) => new Set(c.choices.map((ch) => JSON.stringify(ch.value))).size > 1),
           dropped: [...dropped] };
}

async function snapshots(store: Store, source: string, page: string): Promise<{ all: Snapshot[]; unreadable: number }> {
  const pre = prefix(source, page);
  const all: Snapshot[] = [];
  let unreadable = 0;
  for (const folder of await store.folders(await store.answersNotebook())) {
    for (const row of await store.list(folder)) {
      if (!row.title.startsWith(pre) || row.deleted_time || row.is_conflict) continue;
      const n = await store.read(row.id);
      const s = n && !n.deleted_time ? parseSnapshot(n, source, page) : null;
      if (s) all.push(s);
      else unreadable++;
    }
  }
  return { all, unreadable };
}

async function state(store: Store, note: NoteRow, form: Form): Promise<State & { other: Answers }> {
  const { all, unreadable } = await snapshots(store, note.id, form.page);
  const h = heads(all);
  const m = merge(form, h.heads);
  return {
    source: note.id, page: form.page, form, heads: h.heads.map((s) => ({ id: s.id, at: s.at })), values: m.values,
    conflicts: m.conflicts, missing: h.missing, unreadable, dropped: m.dropped,
    draft: await store.getDraft(draftKey(note.id, form.page)), other: m.other,
  };
}
const publicState = ({ other: _other, ...s }: State & { other: Answers }): State => s;

function cell(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;"));
}

export function snapshotBody(source: string, title: string, fields: Field[], values: Answers, json: string, at: string): string {
  const rows = fields.map((f) => "| " + cell(f.label) + " | " + cell(showValue(f, values[f.id] ?? null)) + " |");
  return [
    "Answers for [" + cell(title) + "](:/" + source + "), saved " + at + " by the Interactive Pages plugin.",
    "", "Do not edit this note: each save adds a new one. Delete old ones only if you no longer need their history.",
    "", "| Question | Answer |", "|---|---|", ...rows, "", "```json", json, "```",
  ].join("\n");
}

export function journal(store: Store) {
  let saving = false;
  return async (m: unknown): Promise<Reply> => {
    try {
      check(isDict(m) && typeof m.action === "string", "Invalid request.");
      const note = await store.selected();
      usable(note);
      const form = pageIn(note, m.page);
      const key = draftKey(note.id, form.page);

      if (m.action === "load") return { ok: true, state: publicState(await state(store, note, form)) };

      if (m.action === "draft" || m.action === "discard") {
        if (m.action === "discard") await store.setDraft(key, null);
        else {
          const fit = fitAnswers(form, m.values).fit;
          const parents = Array.isArray(m.parents) ? m.parents.filter((p): p is string => typeof p === "string" && NOTE_ID.test(p)) : [];
          await store.setDraft(key, { values: fit, parents, at: store.now() });
        }
        return { ok: true };
      }

      check(m.action === "save", "Invalid request.");
      check(!saving, "A save is already in progress.");
      saving = true;
      try {
        const before = await state(store, note, form);
        const parents = Array.isArray(m.parents) ? m.parents : [];
        const tips = before.heads.map((h) => h.id);
        if (JSON.stringify([...parents].sort()) !== JSON.stringify([...tips].sort()))
          return { ok: false, stale: true, error: "Newer answers arrived (from sync or another window). Review them, then save again.",
                   state: publicState(before) };
        check(isDict(m.values), "Invalid answers.");
        const byId = new Map(form.fields.map((f) => [f.id, f]));
        const values: Answers = {};
        for (const [k, v] of Object.entries(m.values)) {
          const f = byId.get(k);
          check(f, "Unknown field " + String(k) + ". Reopen the note.");
          check(validFor(f, v), "\u201c" + f.label + "\u201d has an invalid answer.");
          values[k] = v as Value;
        }
        for (const f of form.fields) if (!(f.id in values)) values[f.id] = before.values[f.id] ?? null;
        const at = store.now();
        const record = { format: SNAPSHOT_FORMAT, source: note.id, page: form.page, at, parents: tips,
                         values: { ...before.other, ...values } };
        // Escape characters that matter to Markdown/HTML so the JSON line survives any renderer untouched.
        const json = JSON.stringify(record).replace(/[`<>&\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
        let folders = await store.folders(await store.answersNotebook(), note.parent_id);
        if (!folders.length) folders = [await store.createFolder(await store.answersNotebook())];
        const title = (note.title || "Untitled").slice(0, 120);
        const body = snapshotBody(note.id, title, form.fields, values, json, at);
        const id = await store.create({ parent_id: folders[0]!, title: prefix(note.id, form.page) + at, body });
        const copy = await store.read(id);
        check(copy && copy.body.trim() === body.trim() && parseSnapshot(copy, note.id, form.page),
              "The answer note could not be read back. Check the answers notebook before saving again.");
        await store.setDraft(key, null);
        const after = await state(store, note, form);
        return { ok: true, state: { ...publicState(after), saved: id } };
      } finally {
        saving = false;
      }
    } catch (e) {
      return { ok: false, error: e instanceof PageError ? e.message : "Something went wrong. Your edits are still on screen; check sync and try again." };
    }
  };
}

function validFor(f: Field, v: unknown): boolean {
  if (isAction(f)) return v === null || validValue(f, v);
  return fitAnswers({ page: "x", fields: [f] }, { [f.id]: v }).fit[f.id] !== undefined || v === null;
}

