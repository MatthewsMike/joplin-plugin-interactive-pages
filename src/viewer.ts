// Runs in Joplin's note viewer. Enhances the static page from html.ts: tabs, live controls, loading and
// saving answers through the plugin, draft keeping and version reconciliation. It never parses YAML.
import { validValue, type Answers, type Field, type Form, type Value } from "./model";
import type { Reply, State } from "./store";

declare const webviewApi: { postMessage(id: string, m: unknown): Promise<Reply> } | undefined;

const DRAFT_DELAY = 600;
const lastTab = new Map<string, number>();       // survives re-renders within this viewer
// A link whose target ends in "#ip-tab=<tab title>" opens that tab on the page it leads to (e.g. a "back to the
// list" link). The wish is kept briefly in localStorage, because the viewer may be rebuilt for the next note.
const PENDING = "interactive-pages:pending-tab";
const tabName = (s: string) => s.replace(/\s*\(\d+\)\s*$/, "").trim().toLowerCase();

let listening = false;
function rememberTabLinks() {
  // anywhere in the note, not only inside a page: a script may put links below the page (e.g. under Save)
  if (listening) return;
  listening = true;
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a");
    const m = a ? /ip-tab=([^"'&#\s)<>]+)/.exec(a.outerHTML) : null;
    if (!m) return;
    try {
      localStorage.setItem(PENDING, JSON.stringify({ tab: decodeURIComponent(m[1]!), at: Date.now() }));
    } catch { /* storage unavailable: the link still opens the page */ }
  }, true);
}

function pendingTab(titles: string[]): number | null {
  try {
    const raw = localStorage.getItem(PENDING);
    if (!raw) return null;
    const p = JSON.parse(raw) as { tab?: string; at?: number };
    if (!p.tab || !p.at || Date.now() - p.at > 60_000) { localStorage.removeItem(PENDING); return null; }
    const i = titles.findIndex((t) => tabName(t) === tabName(p.tab!));
    if (i >= 0) localStorage.removeItem(PENDING);
    return i >= 0 ? i : null;
  } catch {
    return null;
  }
}

function setupTabs(shell: HTMLElement, pageId: string) {
  const tabs = Array.from(shell.querySelectorAll<HTMLButtonElement>(".ip-tabs [role=tab]"));
  const panels = Array.from(shell.querySelectorAll<HTMLElement>(".ip-panel"));
  if (tabs.length < 2) return;
  const show = (i: number, focus = false) => {
    tabs.forEach((t, j) => {
      t.setAttribute("aria-selected", String(i === j));
      t.tabIndex = i === j ? 0 : -1;
    });
    panels.forEach((p, j) => (p.hidden = i !== j));
    lastTab.set(pageId, i);
    if (focus) tabs[i]!.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => show(i));
    t.addEventListener("keydown", (e) => {
      const k = e.key;
      const n = k === "ArrowRight" ? i + 1 : k === "ArrowLeft" ? i - 1 : k === "Home" ? 0 : k === "End" ? tabs.length - 1 : null;
      if (n === null) return;
      e.preventDefault();
      show((n + tabs.length) % tabs.length, true);
    });
  });
  const wanted = pendingTab(tabs.map((t) => t.textContent || ""));
  show(wanted ?? Math.min(lastTab.get(pageId) ?? 0, tabs.length - 1));
}

function setupGallery(shell: HTMLElement) {
  const gallery = shell.querySelector<HTMLElement>(".ip-gallery.ip-multi");
  const strip = gallery?.querySelector<HTMLElement>(".ip-slides");
  if (!gallery || !strip) return;
  const slides = Array.from(strip.querySelectorAll<HTMLElement>(".ip-slide"));
  const prev = el("button", "ip-prev", "‹"), next = el("button", "ip-next", "›");
  const dots = el("div", "ip-dots"), count = el("div", "ip-count");
  prev.type = next.type = "button";
  prev.setAttribute("aria-label", "Previous image");
  next.setAttribute("aria-label", "Next image");
  const at = () => Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
  const go = (i: number) => {
    const n = (i + slides.length) % slides.length;
    strip.scrollTo({ left: n * strip.clientWidth, behavior: "smooth" });
  };
  const paint = () => {
    const i = Math.min(at(), slides.length - 1);
    count.textContent = i + 1 + " / " + slides.length;
    Array.from(dots.children).forEach((d, j) => d.setAttribute("aria-current", String(i === j)));
  };
  slides.forEach((_, i) => {
    const d = el("button", "ip-dot");
    d.type = "button";
    d.setAttribute("aria-label", "Image " + (i + 1));
    d.addEventListener("click", () => go(i));
    dots.append(d);
  });
  prev.addEventListener("click", () => go(at() - 1));
  next.addEventListener("click", () => go(at() + 1));
  strip.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      go(at() + (e.key === "ArrowRight" ? 1 : -1));
    }
  });
  let t: ReturnType<typeof setTimeout> | undefined;
  strip.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(paint, 60); }, { passive: true });
  gallery.append(prev, next, dots, count);
  paint();
}

interface Control { get(): Value | typeof BAD; set(v: Value): void }
const BAD = Symbol("bad");

function control(box: HTMLElement, f: Field, onChange: () => void,
                 onAction: (v: string) => void = () => undefined): Control {
  if (f.type === "action") {
    const buttons = Array.from(box.querySelectorAll<HTMLButtonElement>(".ip-actions button"));
    buttons.forEach((b) => b.addEventListener("click", () => onAction(b.dataset.v!)));
    // a press is saved at once, never held as a value (pressAction marks the button it just saved)
    return { get: () => null, set: () => undefined };
  }
  if (f.type === "radio" || f.type === "rating") {
    const buttons = Array.from(box.querySelectorAll<HTMLButtonElement>(".ip-choices button"));
    let value: Value = null;
    const paint = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(JSON.parse(b.dataset.v!) === value)));
    buttons.forEach((b) => b.addEventListener("click", () => {
      const v = JSON.parse(b.dataset.v!) as Value;
      value = value === v ? null : v;
      paint();
      onChange();
    }));
    return { get: () => value, set: (v) => { value = v; paint(); } };
  }
  if (f.type === "checklist") {
    const boxes = Array.from(box.querySelectorAll<HTMLInputElement>(".ip-checks input"));
    boxes.forEach((b) => b.addEventListener("change", onChange));
    return {
      get: () => boxes.filter((b) => b.checked).map((b) => b.dataset.v!),
      set: (v) => boxes.forEach((b) => (b.checked = Array.isArray(v) && v.includes(b.dataset.v!))),
    };
  }
  if (f.type === "checkbox") {
    const input = box.querySelector<HTMLInputElement>("input")!;
    input.addEventListener("change", onChange);
    return { get: () => input.checked, set: (v) => (input.checked = v === true) };
  }
  const input = box.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")!;
  const grow = () => {
    if (input instanceof HTMLTextAreaElement && box.closest(".ip-notes")) {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight + 2, 600) + "px";
    }
  };
  input.addEventListener("input", grow);
  input.addEventListener("input", onChange);
  input.addEventListener("change", onChange);
  return {
    get: () => {
      if (input instanceof HTMLInputElement && input.type === "number") {
        if (input.validity.badInput) return BAD;
        return input.value === "" ? null : input.valueAsNumber;
      }
      return input.value === "" ? null : input.value;
    },
    set: (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      if (input.value !== s) input.value = s;
      requestAnimationFrame(grow);
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

function mount(shell: HTMLElement) {
  const form = JSON.parse(shell.dataset.ipForm || "{}") as Form;
  const channel = shell.dataset.ipScript || "";
  shell.classList.add("ip-live");
  rememberTabLinks();
  setupTabs(shell, form.page);
  setupGallery(shell);
  if (!form.fields?.length) return;

  const info = shell.querySelector<HTMLElement>(".ip-info")!;
  const save = shell.querySelector<HTMLButtonElement>(".ip-save")!;
  const review = shell.querySelector<HTMLElement>(".ip-review")!;
  const sets = Array.from(shell.querySelectorAll<HTMLFieldSetElement>("fieldset.ip-controls"));
  const controls = new Map<string, Control>();
  let heads: string[] = [], saved: Answers = {}, ready = false, busy = false, blocked = false;
  let draftTimer: ReturnType<typeof setTimeout> | undefined;

  const current = (): Answers | null => {
    const out: Answers = {};
    for (const f of form.fields) {
      const v = controls.get(f.id)!.get();
      if (v === BAD || !validValue(f, v)) return null;
      out[f.id] = v;
    }
    return out;
  };
  // An unticked box and an empty checklist mean the same as "no answer" when comparing with what is saved.
  const norm = (f: Field, v: Value | undefined) =>
    JSON.stringify(v === undefined || v === false && f.type === "checkbox" || (Array.isArray(v) && !v.length) ? null : v);
  const dirty = () => {
    const c = current();
    return c === null || form.fields.some((f) => f.type !== "action" && norm(f, c[f.id]) !== norm(f, saved[f.id]));
  };
  const paint = (message?: string) => {
    sets.forEach((s) => (s.disabled = !ready || busy));
    const valid = current() !== null;
    save.disabled = !ready || busy || blocked || !valid || (!dirty() && heads.length < 2);   // several heads: saving merges them
    save.textContent = busy ? "Saving…" : "Save answers";
    if (message !== undefined) info.textContent = message;
    else if (ready && !busy) {
      info.textContent = !valid ? "Check the highlighted numbers (currency allows two decimals)."
        : blocked ? "Choose a value for each differing answer above, then save."
        : dirty() ? "Unsaved changes. They are kept on this device until you save or discard them."
        : heads.length ? "Saved " + when(lastAt) + "." : "No answers saved yet.";
    }
    shell.classList.toggle("ip-dirty", ready && dirty());
  };
  let lastAt = "";

  for (const f of form.fields) {
    const box = shell.querySelector<HTMLElement>('.ip-field[data-field="' + CSS.escape(f.id) + '"]');
    if (!box) continue;
    controls.set(f.id, control(box, f, () => {
      box.classList.toggle("ip-invalid", (() => { const v = controls.get(f.id)!.get(); return v === BAD || !validValue(f, v); })());
      paint();
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        const c = current();
        if (c && dirty()) void send({ action: "draft", values: c, parents: heads }).catch(() => undefined);
        else if (!dirty()) void send({ action: "discard" }).catch(() => undefined);
      }, DRAFT_DELAY);
    }, (v) => void pressAction(box, v, f.id)));
  }
  // A press is confirmed beside its buttons (the form's status line can be a screen away, below the form).
  async function pressAction(box: HTMLElement, v: string, id: string) {
    let note = box.querySelector<HTMLElement>(".ip-action-note");
    if (!note) {
      note = el("div", "ip-action-note");
      note.setAttribute("role", "status");
      box.querySelector(".ip-actions")?.after(note);
    }
    const pressed = Array.from(box.querySelectorAll<HTMLButtonElement>(".ip-actions button")).find((b) => b.dataset.v === v);
    const label = pressed?.textContent || v;
    box.classList.remove("ip-action-failed");
    if (pressed) pressed.textContent = "Saving\u2026";
    note.textContent = "";
    const ok = await saveNow({ [id]: v }, "\u201c" + v + "\u201d saved");
    if (pressed) pressed.textContent = label;
    box.querySelectorAll(".ip-actions button").forEach((b) => b.setAttribute("aria-pressed", String(ok && b === pressed)));
    box.classList.toggle("ip-action-failed", !ok);
    note.textContent = ok ? "\u2713 \u201c" + v + "\u201d saved at " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "."
      : "Not saved: " + info.textContent;
  }
  const fill = (values: Answers) => form.fields.forEach((f) => controls.get(f.id)?.set(values[f.id] ?? null));

  const discard = el("button", "ip-discard", "Discard changes");
  discard.type = "button";
  discard.addEventListener("click", () => {
    fill(saved);
    shell.querySelectorAll(".ip-invalid").forEach((n) => n.classList.remove("ip-invalid"));
    void send({ action: "discard" }).catch(() => undefined);
    paint();
  });
  save.before(discard);

  async function send(m: Record<string, unknown>): Promise<Reply> {
    if (typeof webviewApi === "undefined") throw new Error("no api");
    return webviewApi.postMessage(channel, { ...m, page: form.page });
  }

  function apply(s: State, note = "") {
    heads = s.heads.map((h) => h.id);
    lastAt = s.heads.length ? s.heads[s.heads.length - 1]!.at : "";
    saved = s.values;
    fill(s.values);
    review.replaceChildren();
    review.hidden = true;
    blocked = false;
    const warnings: string[] = [];
    if (s.missing) warnings.push(s.missing + " earlier version(s) not found yet (still syncing, or deleted). Current answers are shown.");
    if (s.unreadable) warnings.push(s.unreadable + " answer note(s) could not be read and were skipped.");
    if (s.dropped.length) warnings.push("Saved answers for " + s.dropped.join(", ") + " no longer fit the form and were left out.");
    if (s.conflicts.length) {
      blocked = true;
      review.append(el("strong", "", "Answers were saved on " + s.heads.length + " devices or windows without syncing in between. Pick one value for each:"));
      for (const c of s.conflicts) {
        const row = el("div", "ip-conflict");
        row.append(el("div", "ip-label", c.label));
        const choices = el("div", "ip-choices");
        c.choices.forEach((ch) => {
          const b = el("button", "", ch.shown + " · " + when(ch.at));
          b.type = "button";
          b.addEventListener("click", () => {
            controls.get(c.field)?.set(ch.value);
            choices.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
            row.dataset.done = "1";
            blocked = Array.from(review.querySelectorAll<HTMLElement>(".ip-conflict")).some((r) => !r.dataset.done);
            paint();
          });
          choices.append(b);
        });
        row.append(choices);
        review.append(row);
      }
      review.hidden = false;
    }
    if (warnings.length) {
      const w = el("div", "ip-warn", warnings.join(" "));
      review.prepend(w);
      review.hidden = false;
    }
    if (s.draft && !s.conflicts.length) {
      const sameBase = JSON.stringify([...s.draft.parents].sort()) === JSON.stringify([...heads].sort());
      fill({ ...s.values, ...s.draft.values });
      note = (sameBase ? "Restored unsaved changes from " : "Restored unsaved changes (made before newer answers arrived) from ")
        + when(s.draft.at) + ".";
    }
    ready = true;
    paint(note || undefined);
  }

  // A save of the form as it stands, plus `extra` (an action button's press). Unsaved edits go along with it.
  async function saveNow(extra: Answers = {}, done = "Saved"): Promise<boolean> {
    const values = current();
    if (!ready || busy) return false;
    if (!values) { paint("Check the highlighted answers first."); return false; }
    if (blocked) { paint("Choose a value for each differing answer above first."); return false; }
    Object.assign(values, extra);
    busy = true;
    paint("Saving…");
    try {
      const r = await send({ action: "save", values, parents: heads });
      busy = false;
      if (r.ok && r.state) {
        apply(r.state, done + ". A new answer note was added; sync will copy it to your other devices.");
        return true;
      }
      if (!r.ok && r.stale && r.state) {
        const mine = values;
        apply(r.state);
        fill({ ...r.state.values, ...mine });
        paint(r.error);
      } else paint(!r.ok ? r.error : "Save failed.");
    } catch {
      busy = false;
      paint("Could not reach the plugin. Your edits are still here; try again.");
    }
    return false;
  }
  save.addEventListener("click", () => void saveNow());

  paint("Loading answers…");
  send({ action: "load" }).then((r) => {
    if (r.ok && r.state) apply(r.state);
    else paint(!r.ok ? r.error : "Could not load answers.");
  }, () => {
    shell.classList.add("ip-readonly");
    paint("Read-only here: answers load in Joplin's Markdown viewer with the Interactive Pages plugin.");
  });
}

const done = new WeakSet<Element>();
function scan() {
  document.querySelectorAll<HTMLElement>(".ip-page .ip-shell").forEach((shell) => {
    if (done.has(shell)) return;
    done.add(shell);
    shell.querySelector(".ip-static-note")?.remove();     // the script runs here, so this is the live viewer
    try {
      mount(shell);
    } catch {
      shell.classList.remove("ip-live");
    }
  });
}
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    scan();
  });
}).observe(document.documentElement, { childList: true, subtree: true });
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan);
else scan();
