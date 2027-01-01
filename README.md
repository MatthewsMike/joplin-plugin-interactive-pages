# Interactive Pages for Joplin

Turn a YAML block in a note into a tabbed page with cards, score bars, Markdown and a short form. It's built
for pages that scripts generate, such as a research tracker, a candidate shortlist or an inspection checklist.
You answer the form in Joplin, and the answers are saved where a script can read them back.

![A generated page with cards, bars and a form](images/preview.png)

- **Readable everywhere.** Without the plugin, in exports, in print and in the rich text editor, the page still
  shows every tab in order, with its answers as text. The YAML stays readable in the Markdown editor.
- **Answers never get overwritten.** Each save adds a small note to an answers notebook, and the plugin never
  edits or deletes notes. If two devices save while offline, both versions survive. The page then asks you to
  pick a value only for the answers that differ.
- **Safe to regenerate.** A script can rewrite the page as often as it likes, including the facts, wording
  and even the form. Answers are matched by field ID, so they carry across.
- **Drafts are kept.** Unsaved edits survive the page re-rendering, for example when sync or your script
  updates the note, and survive restarting Joplin on that device.

It works in Joplin 3.5 or later, on desktop and mobile. It makes no network requests and has no settings you
need to change.

## Install

From Joplin: **Tools › Options › Plugins**, search for *Interactive Pages*, then install and restart. On
Android, the same list is under **Configuration › Plugins**.

To try it, paste [Example.md](Example.md) into a new note and view it in the Markdown viewer.

## Writing a page

Put one fenced block per page in a note. The fence language is `interactive`:

````markdown
```interactive
id: woodland-12                # stable ID: letters, digits, - and _, starting with a letter
title: 12 Woodland Road
subtitle: Truro, NS · [listing](https://example.com)   # Markdown allowed
badge: Shortlisted             # small label above the title
score: 87                      # 0-100, drawn as a ring
score_label: Fit
images:                        # optional slideshow: Joplin resources (:/id) or image URLs
  - ":/0123456789abcdef0123456789abcdef"
  - {src: ":/fedcba9876543210fedcba9876543210", caption: From the road}
updated: 2026-12-28
tabs:
  - title: Overview
    facts:                     # cards: "label: value", or {value, tone, hint}
      Asking price: "$249,900"
      Foundation: {value: Stone, tone: warn, hint: not concrete}
    bars:                      # 0-100 by default, or {value, max, tone, note, image, link}
      Trails: 90
      Internet: {value: 40, tone: warn, note: not confirmed}
      12 Main St: {value: 82, image: ":/<resource id>", link: ":/<note id>"}   # small thumbnail; label opens the link
    markdown: |                # free Markdown: tables, lists, images, links
      Anything you like.
    details:                   # expandable sections: "title: Markdown"
      Before making an offer: Request the septic records.
    fields:
      - {id: decision, type: radio, label: Visit?, options: [Yes, Maybe, No]}
```
````

Notes:
- **Tones** are `good`, `warn`, `bad` or `info`. They colour the card's edge or the bar.
- **Quote** values that YAML would otherwise read as numbers, dates or booleans if you want them shown
  exactly as typed (`"$249,900"`, `"07"`).
- **Images:** `images` shows a slideshow under the header, with arrows, dots, swipe and the arrow keys. Without
  the plugin it is still a swipeable strip, and in print the images are laid out in a grid. A single `image:` also
  works. Up to 30.
- **Notes box:** `notes: Personal observations` (or `{label, placeholder, hint, id}`) adds a box below the tabs,
  visible on every tab, for free text up to 20,000 characters. It's saved with the other answers (field ID `notes`
  unless you set one), so a script that regenerates the page never touches what you wrote there.
- **Several pages** can share one note, as long as each block has its own `id`.

### Field types

| type | answer | options |
|---|---|---|
| `text` | text, up to 4,000 characters | `placeholder` |
| `number` | any number | `min`, `max`, `placeholder` |
| `currency` | a number of zero or more, with at most 2 decimals | `min`, `max` |
| `rating` | 1 to `max` stars (default 5) | `max` (2-10) |
| `radio` | one of `options`, shown as buttons | `options` (2+) |
| `select` | one of `options`, shown as a drop-down | `options` (2+) |
| `checklist` | several of `options` | `options` (1+) |
| `checkbox` | yes or no | `placeholder` (the checkbox text) |
| `date` | `YYYY-MM-DD` | |
| `action` | a button press, saved at once (1.5.0+) | `options` (1-6) |

An **`action`** field is a row of buttons that save as soon as one is pressed, together with any unsaved
answers, with no Save click. The pressed button shows "Saving…", then a ✓, with "✓ “Next stage” saved at 9:41 PM."
right under the buttons (1.5.1+), where a long form's status line would be out of sight. The press is recorded in
that answer note (`"move": "Next stage"`) as an event, not a setting: after the page reloads no button is
highlighted, it never counts as an unsaved change or a conflict between devices, and the next save records `null`. A script reading the answers acts on each press once (by the answer note's
time), and can change the buttons freely: an earlier press that no longer matches them is ignored, without a
warning. An action field takes no default `value`.

Every field needs a unique `id` and a `label`. A field can also take:
- **`hint`:** short help text below the label; Markdown works.
- **`value`:** a default answer, used until something is saved.

### Links that open a tab

A link anywhere in a page can name the tab it should open on the page it leads to: end the link with
`#ip-tab=<tab title>`, for example `[← Inbox list](:/<note id>#ip-tab=Inbox)`. The match ignores case and a
count in brackets, so `Inbox` opens a tab titled "Inbox (4)". Without the plugin (or before 1.4.0), the link
still opens the note.

### Limits

A page can have up to 12 tabs, 40 fields per tab, 100 fields in total and 64,000 characters. If a page has an
error, the plugin shows the error and the raw YAML instead of the page, and nothing is lost.

## Generating pages from a script

The plugin is designed so that a script owns the page and you own the answers.

1. **Write the block.** Through the [Joplin Data API](https://joplinapp.org/help/api/references/rest_api), a
   script creates or updates a note containing an `interactive` block. Keep the rest of the note for the
   person: a script that regenerates the page should replace only the text between the fences, or own the
   whole note and leave personal notes in a different one.
2. **Keep IDs stable.** Answers are tied to the note's ID, the page `id` and each field `id`. Facts,
   wording, labels, tabs and field order can all change freely.
   - **Removing a field:** its saved answer is carried forward quietly, and comes back if the field returns.
   - **Changing a field's type or options:** an old answer that no longer fits is left out, with a notice.
3. **Read answers back** from the answers notebook (below). Never edit or delete answer notes from a script;
   only add pages.
4. **Link the attachments you show.** Joplin can be set to download attachments only when a note is viewed.
   It then fetches only the attachments the note links to in Markdown (`](:/id)`); a resource that appears
   only inside the block's YAML is never fetched, and the slideshow shows a placeholder on that device. Add
   a line after the block such as `Photos: [1](:/id1) · [2](:/id2)`.

Answers are saved in an answers notebook inside the page's own top-level notebook when one exists (so a
script can create one next to its pages); otherwise in the first notebook with that title. All of them are
read.

### Where answers are stored

Answers are stored in a notebook titled **Interactive Pages answers**. You can rename it in the plugin
settings; use the same title on every device. Each save creates one note:

- **Title:** `IP <source note id> <page id> <ISO time>`.
- **Body:** a readable table of the answers, followed by one line of JSON in a final ```` ```json ```` fence:

```json
{"format":2,"source":"<note id>","page":"woodland-12","at":"2026-12-28T15:04:05.000Z",
 "parents":["<earlier answer note id>"],"values":{"decision":"Maybe","appeal":4,"checks":["Roof"]}}
```

(Shown on two lines here; in the note it is a single line.) The characters `` ` < > & `` are written as
`\u0060 \u003c \u003e \u0026`, so the JSON survives any Markdown renderer. A standard JSON parser reads them
back.

To read the current answers for a page:
1. **Find the snapshots.** Read every note in the answers notebook(s) whose title starts with
   `IP <source> <page> ` and that isn't in the trash.
2. **Parse each one.** Take the last ```` ```json ```` block and keep records with `"format": 2` whose
   `source` and `page` match.
3. **Find the heads:** records whose ID (the note ID) no other record lists in `parents`.
4. **Pick the values.**
   - **One head:** its `values` are the current answers.
   - **More than one head:** devices saved while offline. Treat the differing fields as unresolved, or use
     the newest head's value and flag it. The person reconciles them in Joplin, and the next save lists all
     heads as parents.
   - **Never decide by timestamp alone**; device clocks differ.

If a `parents` entry is missing, an older note was deleted or hasn't synced yet. That's fine: use the heads
you have.

A minimal Python reader:

```python
import json, re

def current_answers(notes, source, page):
    """notes: dicts with id, title, body from the answers notebook(s)."""
    recs = {}
    for n in notes:
        if not n["title"].startswith(f"IP {source} {page} "):
            continue
        m = re.search(r"```json\n(\{[^\n]*\})\n```\s*$", n["body"])
        if m:
            r = json.loads(m.group(1))
            if r.get("format") == 2 and r.get("source") == source and r.get("page") == page:
                recs[n["id"]] = r
    named = {p for r in recs.values() for p in r["parents"]}
    heads = [r for i, r in recs.items() if i not in named]
    return heads   # one head: heads[0]["values"]; several: needs reconciling
```

## Privacy and safety

- **No network.** The plugin only reads notes and creates notes and notebooks: no network, no telemetry and
  no external code.
- **Answers are ordinary notes.** They sync and encrypt like every other note. Keep the answers notebook
  private if your answers are personal.
- **Escaping and Markdown.** Page text is escaped. Markdown in the page goes through Joplin's own renderer,
  with the same rules as the rest of the note.

## Development

You'll need Node 20 or later. Tests also need Chromium (set `CHROME_PATH`, or use the Playwright image):

```sh
npm ci
npm test              # type-check, build, unit tests and a browser test
SCREENSHOT=1 npm test # also refreshes images/preview.png
```

The build writes `dist/`, then `publish/<id>.jpl` and `publish/<id>.json`: the files the Joplin plugin
repository reads.

| File | Role |
|---|---|
| `src/model.ts` | page format, validation and answer rules |
| `src/html.ts` | page to static HTML (works without JavaScript) |
| `src/renderer.ts` | markdown-it content script |
| `src/viewer.ts`, `src/pages.css` | tabs, live form, drafts and reconciliation in the note viewer |
| `src/store.ts` | answer notes: discovery, heads, per-field conflicts, verified saves |
| `src/index.ts` | Joplin API glue and settings |

### Publishing

Plugins reach Joplin's plugin list through npm:
- the package name starts with `joplin-plugin-`;
- the `joplin-plugin` keyword is set;
- `publish/` holds the `.jpl` and `.json` files.

Run `npm publish` after `npm test`. If you fork this plugin, set your own `id`, `author`, `homepage_url` and
`repository_url` in `src/manifest.json`, and the copyright line in `LICENSE`. A plugin ID can't change after
release. Screenshots appear on the plugin website only when `repository_url` points to the GitHub repository
that holds `images/`.

Licence: MIT. Bundles [yaml](https://github.com/eemeli/yaml) (ISC); their licence files are in the `.jpl`.
