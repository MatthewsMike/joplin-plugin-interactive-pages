// Builds dist/ and publish/<id>.jpl + publish/<id>.json the way the Joplin plugin repository expects.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { create } from "tar";

const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (manifest.version !== pkg.version) throw new Error(`manifest version ${manifest.version} != package.json ${pkg.version}`);
const CATEGORIES = ["appearance", "developer tools", "productivity", "themes", "integrations", "viewer", "search", "tags",
  "editor", "files", "personal knowledge management"];
for (const c of manifest.categories ?? []) if (!CATEGORIES.includes(c)) throw new Error(`invalid category ${c}`);
for (const s of manifest.screenshots ?? []) if (existsSync(s.src) && statSync(s.src).size > 1024 * 1024) throw new Error(`${s.src} is over 1 MB`);

rmSync("dist", { force: true, recursive: true });
mkdirSync("dist/icons", { recursive: true });
const common = { bundle: true, platform: "browser", target: "es2020", format: "iife", minify: true, legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' } };
await build({ ...common, entryPoints: ["src/index.ts"], outfile: "dist/index.js" });
await build({ ...common, entryPoints: ["src/viewer.ts"], outfile: "dist/viewer.js" });
// Joplin loads the markdown-it content script as a CommonJS module and reads module.exports.default.
// Browser platform on purpose: the mobile app has no Node, so the bundle must not require("process"/"buffer").
await build({ ...common, format: "cjs", entryPoints: ["src/renderer.ts"], outfile: "dist/renderer.js" });
copyFileSync("src/pages.css", "dist/pages.css");
copyFileSync("src/manifest.json", "dist/manifest.json");
for (const f of readdirSync("images")) if (f.startsWith("icon")) copyFileSync("images/" + f, "dist/icons/" + f);
copyFileSync("node_modules/yaml/LICENSE", "dist/YAML-LICENSE.txt");
copyFileSync("LICENSE", "dist/LICENSE.txt");

mkdirSync("publish", { recursive: true });
const jpl = `publish/${manifest.id}.jpl`;
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = `${d}/${f}`; statSync(p).isDirectory() ? walk(p) : files.push(p.slice(5)); } };
walk("dist");
await create({ file: jpl, cwd: "dist", portable: true, strict: true }, files.sort());
const info = { ...manifest, _publish_hash: "sha256:" + createHash("sha256").update(readFileSync(jpl)).digest("hex"), _publish_commit: "" };
writeFileSync(`publish/${manifest.id}.json`, JSON.stringify(info, null, "\t"));
console.log(`built ${jpl} (${files.length} files)`);
if (!existsSync("images/preview.png")) console.warn("images/preview.png missing (npm test with SCREENSHOT=1 makes it)");
