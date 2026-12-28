// Plugin entry: registers the renderer and answers the viewer's messages through the Joplin data API.
// It only reads notes and creates notes/notebooks; it never updates or deletes any.
import { SCRIPT_ID } from "./model";
import { journal, type Draft, type ListRow, type NoteRow } from "./store";

interface Paged<T> { items: T[]; has_more: boolean }
declare const joplin: {
  plugins: { register(p: { onStart: () => Promise<void> }): void };
  contentScripts: {
    register(type: string, id: string, path: string): Promise<void>;
    onMessage(id: string, fn: (m: unknown) => Promise<unknown>): Promise<void>;
  };
  workspace: { selectedNote(): Promise<{ id: string } | null> };
  settings: {
    registerSection(name: string, s: { label: string; iconName?: string; description?: string }): Promise<void>;
    registerSettings(s: Record<string, Record<string, unknown>>): Promise<void>;
    value(key: string): Promise<unknown>;
    setValue(key: string, value: unknown): Promise<void>;
  };
  data: {
    get(path: string[], query?: Record<string, unknown>): Promise<unknown>;
    post(path: string[], query: null, body: Record<string, unknown>): Promise<{ id: string }>;
  };
};

const NOTE_FIELDS = ["id", "parent_id", "title", "body", "is_conflict", "deleted_time", "encryption_applied"];
const DEFAULT_NOTEBOOK = "Interactive Pages answers";
const MAX_DRAFTS = 50;

async function all<T>(path: string[], fields: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 200; page++) {
    const r = (await joplin.data.get(path, { fields, limit: 100, page })) as Paged<T>;
    out.push(...r.items);
    if (!r.has_more) return out;
  }
  throw new Error("Too many items");
}

async function read(id: string): Promise<NoteRow | null> {
  try {
    return (await joplin.data.get(["notes", id], { fields: NOTE_FIELDS })) as NoteRow;
  } catch {
    return null;
  }
}

async function drafts(): Promise<Record<string, Draft>> {
  try {
    const d = JSON.parse(String((await joplin.settings.value("drafts")) || "{}"));
    return d && typeof d === "object" ? d : {};
  } catch {
    return {};
  }
}

const handle = journal({
  async selected() {
    const n = await joplin.workspace.selectedNote();
    return n ? read(n.id) : null;
  },
  async folders(title, near) {
    const fs = await all<{ id: string; title: string; parent_id?: string; deleted_time?: number }>(
      ["folders"], ["id", "title", "parent_id", "deleted_time"]);
    const parent = new Map(fs.map((f) => [f.id, f.parent_id || ""]));
    const top = (id: string): string => {
      for (let i = 0; i < 50 && parent.get(id); i++) id = parent.get(id)!;
      return id;
    };
    const home = near ? top(near) : "";
    const rank = (id: string) => (home && top(id) === home ? 0 : 1);
    return fs.filter((f) => f.title === title && !f.deleted_time).map((f) => f.id)
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  },
  async createFolder(title) {
    return (await joplin.data.post(["folders"], null, { title })).id;
  },
  list: (folderId) => all<ListRow>(["folders", folderId, "notes"], ["id", "title", "deleted_time", "is_conflict"]),
  read,
  async create(note) {
    return (await joplin.data.post(["notes"], null, note)).id;
  },
  async getDraft(key) {
    return (await drafts())[key] ?? null;
  },
  async setDraft(key, draft) {
    const d = await drafts();
    if (draft) d[key] = draft;
    else delete d[key];
    const keep = Object.entries(d).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, MAX_DRAFTS);
    await joplin.settings.setValue("drafts", JSON.stringify(Object.fromEntries(keep)));
  },
  async answersNotebook() {
    const v = String((await joplin.settings.value("answersNotebook")) || "").trim();
    return v || DEFAULT_NOTEBOOK;
  },
  now: () => new Date().toISOString(),
});

joplin.plugins.register({
  onStart: async () => {
    await joplin.settings.registerSection("interactivePages", {
      label: "Interactive Pages", iconName: "fas fa-clipboard-list",
      description: "Answers are saved as separate notes in one notebook, so sync never overwrites them.",
    });
    await joplin.settings.registerSettings({
      answersNotebook: {
        value: DEFAULT_NOTEBOOK, type: 2, section: "interactivePages", public: true,
        label: "Answers notebook",
        description: "Notebook (by title) that holds answer notes. Created on first save. Use the same title on every device.",
      },
      drafts: { value: "{}", type: 2, section: "interactivePages", public: false, label: "Unsaved drafts (this device)" },
    });
    await joplin.contentScripts.onMessage(SCRIPT_ID, handle as (m: unknown) => Promise<unknown>);
    await joplin.contentScripts.register("markdownItPlugin", SCRIPT_ID, "./renderer.js");
  },
});
