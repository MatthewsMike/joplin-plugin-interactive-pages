// Markdown-it content script: turns each ```interactive fence into a static, readable page.
// Markdown inside the page (facts, details, notes) goes through the same markdown-it instance, so links,
// images and Joplin resources (:/id) behave as anywhere else in the note, including Joplin's sanitising.
import type MarkdownIt from "markdown-it";
import { errorHtml, pageHtml, type Markdown } from "./html";
import { FENCE, parsePage, PageError, SCRIPT_ID } from "./model";

let depth = 0;

export default (context: { contentScriptId?: string }) => ({
  plugin(md: MarkdownIt) {
    const fallback = md.renderer.rules.fence!;
    md.renderer.rules.fence = (tokens, idx, options, env, self) => {
      const token = tokens[idx]!;
      if (token.info.trim() !== FENCE) return fallback(tokens, idx, options, env, self);
      const raw = token.content;
      if (depth > 0) return errorHtml("An interactive page cannot contain another one.", raw);
      const render: Markdown = (src, inline) => (inline ? md.renderInline(src, env) : md.render(src, env));
      depth++;
      try {
        return pageHtml(parsePage(raw), raw, render, context?.contentScriptId || SCRIPT_ID);
      } catch (e) {
        return errorHtml(e instanceof PageError ? e.message : "Could not read this page.", raw);
      } finally {
        depth--;
      }
    };
  },
  assets: () => [{ name: "pages.css" }, { name: "viewer.js" }],
});
