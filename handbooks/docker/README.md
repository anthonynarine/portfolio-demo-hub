# Docker and Compose for Application Developers

A practical engineering handbook and workbook on running a multi-service application in containers: what a
container is, how images and the build cache work, and how Compose turns a web UI, an API, a database, object
storage, a cache and a reverse proxy into one system you can rebuild from scratch. Lumen is the running example in
each chapter's "In Lumen" section. The site's `/docker` page (`src/pages/BookPage.tsx`, data in
`src/data/dockerHandbook.ts`) presents it and serves the PDF.

## One source, two sites

The Markdown in `content/chapters/` is the only copy of the chapters. This site renders it at `/docker/NN` and in the
PDF; the Lumen docs site's sync reads the same files and renders them in its Docker area. Keep chapters plain
Markdown plus the HTML blocks in `notes/WRITERS_BRIEF.md`.

Frontmatter fields (flat `key: value`): `number`, `slug`, `title`, `objective`, `status`.

## Build

Requires Node 20+ and Google Chrome (set `CHROME_PATH` for another Chromium). Fonts load from Google Fonts, so
the build needs a network connection.

```bash
npm ci
npm run build:docker   # handbooks/docker/dist/book.html and public/Docker-and-Compose-for-Application-Developers.pdf
```

## Layout

- `book.json`: title, edition, the promise, the per-chapter loop, the cover mark and the notices.
- `content/contents.md`: the planned table of contents (also in `src/data/dockerHandbook.ts`).
- `content/chapters/NN-slug.md`: one chapter each. Every file here is a written chapter: the PDF includes it and the
  site serves it at `/docker/NN`. `status: draft` prints a draft notice on the chapter.
- `notes/WRITERS_BRIEF.md`: chapter format, accuracy and public-safety rules, and how to draw diagrams.
- `styles/book.css`: the print design (shared with the DICOM and HIPAA handbooks).
- `scripts/build-handbook.mjs docker` (at the site root): Markdown to HTML to PDF.

Every chapter follows the same loop: **What you see, Under the hood, Lab, In Lumen, How it fails, Evidence**, then a
short **Workbook** with **Answers** and a **Sources** line.

## Ground rules

1. **Reviewed before it is final.** Chapters stay `status: draft` until the author has read and worked through them.
2. **Checked against the docs.** Claims are verified against docs.docker.com, the Dockerfile reference, the Compose
   Specification and the OCI specifications, and cited in each chapter's Sources line.
3. **Synthetic and public-safe.** No secrets or secret names, no real hostnames, no internal findings or process.
4. **Publishing**: a push to `main` deploys the live site, so nothing is pushed without the author's OK.
