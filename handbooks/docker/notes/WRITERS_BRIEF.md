# Writers' brief (not part of the book)

Every chapter file: `handbooks/docker/content/chapters/NN-slug.md` (two-digit number, short kebab slug).

## One source, two sites

The chapter Markdown here is the only copy anyone edits. The portfolio site (`/docker`, and the PDF) renders it, and
the Lumen docs site's sync reads the same files and renders them in its own Docker area. So a chapter must be plain,
self-contained Markdown plus the HTML blocks listed below (`.pairs`, `figure.diagram` with inline SVG, the
`.sources` line). No site-specific components, imports, shortcodes, or links that only work on one site; link to
other chapters by name ("Chapter 2"), not by URL.

## Frontmatter (flat `key: value` lines only, no quotes, no colons inside values except the first)

```
---
number: 7
slug: compose-file-map
title: <exactly the title from content/contents.md>
objective: <one sentence: what the reader can do after this chapter>
status: draft
---
```

`slug` matches the file name after the number (`07-compose-file-map.md` -> `compose-file-map`).

## Sections, in this order (same as Chapter 1)

`## What you see` · `## Under the hood` (with `###` subsections) · `## Lab` · `## In Lumen` · `## How it fails` ·
`## Evidence` · `## Workbook` (3 to 5 numbered questions) · `## Answers` (numbered, one per question, 2 to 5
sentences each, explaining why and pointing back to the section or figure) · then one closing line:
`<p class="sources">Sources: ...</p>`

- Length: about 1,800 to 3,000 words. Teach for a developer who has used Docker by copying commands but never
  learned what is underneath. Build on earlier chapters; do not re-teach them, point back ("Chapter 2 showed...").
- The book is generic: any multi-service application (web UI, API, database, object storage, cache, reverse proxy).
  Teach the mechanism for that general case first; Lumen appears only in "In Lumen" as the worked example.
- "What you see" opens from the terminal or Docker Desktop: the command you type, the output or the dashboard you
  look at. Write it in second person. Do NOT invent first-person anecdotes or personal history for the author.
- Markdown: headings, lists, tables, fenced code blocks (```bash, ```dockerfile, ```yaml, ```text). For
  term/definition pairs you may use `<div class="pairs"><div><span>TERM</span><p>Definition.</p></div></div>`
  (keep everything inside one block on consecutive lines, no blank lines inside).
- Labs must run on a laptop with Docker Desktop (or Docker Engine on Linux) and nothing else. Pin every image to an
  exact tag published at least two weeks before writing (`alpine:3.20.3`, never `alpine` or `alpine:latest`). Each
  lab ends with a check the reader runs that proves it worked, and a cleanup step. Synthetic data only.
- Check every command and flag against the official documentation; if you cannot verify a flag, do not use it.

## Accuracy

- Verify every technical claim against docs.docker.com (engine, Desktop, build, Compose), the Dockerfile reference,
  the Compose Specification, the OCI image and runtime specifications, or the Linux man pages (namespaces(7),
  cgroups(7)). Use WebFetch. If you cannot verify a detail, leave it out rather than guess.
- Cite the pages you relied on in the Sources line.

## Public-safe content (the book is published on the author's website and the Lumen docs site)

- Synthetic data only. Example hosts `app.example.org`, IPs from 192.0.2.0/24 (documentation range) or the private
  ranges Compose itself assigns. No real institutions, customers or people.
- No secret names or values, ever: never quote an `.env` file or a secrets file, and never read one to write a
  chapter. Describe secrets by role ("the database password"), not by variable name.
- No real hostnames of hosted services, no identity-provider details, no internal security findings, task IDs, or
  team/agent process.
- "In Lumen": Lumen is the author's vascular ultrasound reporting platform (public portfolio project). It runs as
  one Compose project: a reverse proxy that also serves the built web UI, a Reports API (Django), a Media API
  (FastAPI), PostgreSQL, S3-compatible object storage (MinIO), Redis, and one-shot jobs that create certificates,
  initialize the database and set up storage. Read the Lumen repository for facts; never edit it; never read its
  env or secrets files. Say "planned" for anything that is not on Lumen's main branch.
- No legal or compliance advice; point to the companion HIPAA handbook where regulated data comes up.

## Do not

Edit any file other than your own chapter files. Do not run git commands that change history, do not push.

## Diagrams (required: 1 to 3 per chapter)

Draw the mechanism the chapter teaches: what runs where, the layers of an image, the network between services, the
start-up sequence, a before/after. Not decoration. Label every arrow with what it carries (`HTTP :8000`,
`COPY . .`, `depends_on: healthy`).

Hand-written inline SVG, placed as one HTML block (NO blank lines anywhere inside it, or Markdown breaks it):

```html
<figure class="diagram">
<svg viewBox="0 0 720 260" role="img" aria-label="Same sentence as the caption">
<defs><marker id="dk07-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="160" height="56" rx="4" class="box"/>
<text x="100" y="73" text-anchor="middle">proxy</text>
<line x1="180" y1="68" x2="320" y2="68" marker-end="url(#dk07-arrow)"/>
<text x="250" y="60" text-anchor="middle" class="small">HTTP :8000</text>
<rect x="320" y="40" width="160" height="56" rx="4" class="box accent"/>
</svg>
<figcaption>Figure 7.1 — What the picture shows, in one sentence.</figcaption>
</figure>
```

- The page's stylesheet colors the SVG (light/dark aware): text, lines and arrows use the text color; `class="box"`
  is a framed panel; add `accent` to at most one or two elements that carry the point; `class="small"` for arrow
  labels; `class="muted"` for secondary text; `class="dashed"` for optional/async/planned paths. Do not put
  `fill`/`stroke`/`style`/`font` attributes on shapes or text (only the marker path's `fill="currentColor"`), no
  `<style>`, `<script>`, `<foreignObject>`, images or external references.
- Every id must be unique across the whole site, including the DICOM handbook: prefix with `dk` and the chapter
  number (`dk07-arrow`, `dk07-dot`). Never use the DICOM book's `chNN-` prefix.
- viewBox width 720 (the page scales it); height as needed. Text size is set by CSS (about 13px at 720 wide), so keep
  labels to a few words, boxes at least 120 wide for two words. Align on a grid; even gaps.
- Number figures `Figure N.k` and refer to them in the text.
- No interactive figures (`g.part`, `dl.figure-key`) in this book for now: the Lumen docs site's sync accepts only the
  classes listed below.

## What the Lumen docs site's sync accepts

Chapter HTML is checked against an allowlist there. Allowed: `figure`/`figcaption`, inline SVG tags, the `.pairs`
block, the `.sources` line, simple inline tags (`code`, `em`, `strong`), and `class` attributes (the site checks tags and attribute names, not class values; stick to the classes above:
`diagram`, `box`, `accent`, `small`, `muted`, `dashed`, `bold`, `pairs`, `sources`). Not allowed: `style` attributes, `on*`
handlers, HTML comments, `iframe`, `foreignObject`, or any `url()` that isn't a local `#id` reference. Cross-references
are prose ("Chapter 2 showed..."), never Markdown links to other chapter files.
