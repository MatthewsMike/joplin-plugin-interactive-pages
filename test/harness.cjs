// A small simulated Joplin: notes, folders, settings and the plugin's message channel.
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const root = path.join(__dirname, "..");
const example = fs.readFileSync(path.join(root, "Example.md"), "utf8");

let n = 0;
const nid = () => (++n).toString(16).padStart(32, "0");

function fake(body = example) {
  const folders = [{ id: "f".repeat(32), title: "Homes" }];
  const source = { id: "a".repeat(32), parent_id: folders[0].id, title: "12 Woodland Road", body };
  const notes = [source];
  const settings = {};
  let start, handler, channel, selected = source.id;
  const page = (items, q) => {
    const size = q?.limit ?? 100, p = q?.page ?? 1;
    return { items: items.slice((p - 1) * size, p * size), has_more: items.length > p * size };
  };
  const api = {
    plugins: { register: (p) => (start = p.onStart) },
    contentScripts: { onMessage: async (id, f) => ((channel = id), (handler = f)), register: async () => {} },
    workspace: { selectedNote: async () => notes.find((x) => x.id === selected) ?? null },
    settings: {
      registerSection: async () => {},
      registerSettings: async (s) => { for (const [k, v] of Object.entries(s)) if (!(k in settings)) settings[k] = v.value; },
      value: async (k) => settings[k],
      setValue: async (k, v) => { settings[k] = v; },
    },
    data: {
      get: async (p, q) => {
        if (p[0] === "folders" && p.length === 1) return page(folders, q);
        if (p[0] === "folders" && p[2] === "notes") return page(notes.filter((x) => x.parent_id === p[1]), q);
        if (p[0] === "notes") {
          const x = notes.find((y) => y.id === p[1]);
          if (!x) throw new Error("Not found");
          return { ...x };
        }
        throw new Error("unexpected get " + p.join("/"));
      },
      post: async (p, _q, obj) => {
        const x = { ...obj, id: nid() };
        (p[0] === "folders" ? folders : notes).push(x);
        return { id: x.id };
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, "dist/index.js"), "utf8"), { joplin: api, console });
  return {
    api, notes, folders, settings, source,
    init: () => start(),
    send: async (m) => JSON.parse(JSON.stringify(await handler(JSON.parse(JSON.stringify(m))))),   // Joplin serialises messages
    channel: () => channel,
    select: (id) => (selected = id),
    answers: () => notes.filter((x) => x.title.startsWith("IP ")),
  };
}

function render(md = example, opts = {}) {
  const MarkdownIt = require("markdown-it");
  const parser = new MarkdownIt(opts);
  require(path.join(root, "dist/renderer.js")).default({ contentScriptId: "test.script" }).plugin(parser);
  return parser.render(md);
}

function rawOf(md = example) {
  return md.split("```interactive\n")[1].split("\n```")[0] + "\n";
}

module.exports = { example, fake, render, rawOf };
