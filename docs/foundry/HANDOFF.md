# Portfolio Demo Hub — checkpoint

Read this first after Moonrise. Moonset rewrites it.

## Docker handbook: all 19 chapters drafted (2026-11-29, not pushed)

- The owner asked, via Lumen's orchestrator: "do the complete handbook and push it", and "it should go on my personal
  website, as part of the Writing section". Chapters 4-19 were drafted by five writer agents to
  `handbooks/docker/notes/WRITERS_BRIEF.md`. Every chapter has the full loop, exactly two figures and `status: draft`.
- Checks:
  - Claims verified against docs.docker.com, the Compose spec, the OCI specs, nginx.org and the man pages, and
    cited per chapter.
  - Labs dry-run on this Mac with images already present locally; nothing was pulled. The steps that couldn't run
    are listed in each writer's report: the local registry, the capstone's image build, `apk`/pip downloads, and
    features newer than Compose 2.20.
  - Lumen facts read from `origin/main` only.
  - A final reviewer pass fixed cross-references and contradictions and removed passages that read like internal
    findings.
  - A structure and allowlist check passes on all 19 chapters.
  - All 38 figures were rendered and inspected.
  - Build, lint and diff --check pass; the PDF is about 4 MB.
- `/writing` lists the book as "Handbook · New" (DICOM drops "New"); it is still not on the home page.
- Push: waiting for the owner's OK in this session. After the push, tell Lumen's orchestrator the main SHA, so
  the Lumen docs site (lumen-20) can sync.

## Docker handbook: generic handbook build, Chapters 1-3 drafted (2026-11-29)

- Asked for by the owner via Lumen's orchestrator ("yes go ahead with the portfolio version. but it should be generic
  for any type of setup with lumen as a eample"). Branch `agent/frontend/docker-handbook`, worktree
  `../portfolio-docker`, from `origin/main` `f2a03f7`. Not pushed or merged: that needs the owner's OK.
- **One handbook build for every book.** `scripts/build-handbook.mjs <slug>` replaces `build-dicom-handbook.mjs`
  (`npm run build:dicom`, `npm run build:docker`); the cover mark, front-matter disclaimer and draft notice moved
  into each `book.json`. The DICOM book's generated HTML is unchanged except for the disclaimer's line wrapping
  (old and new script output compared).
- **One landing page and one chapter page for every book.** `src/pages/BookPage.tsx` and `BookChapterPage.tsx`
  (renamed from the DICOM pages) take a `Book` config (`src/data/books.ts`). Each book's config lives in
  `src/data/dicomHandbook.ts` or `src/data/dockerHandbook.ts`, and its chapters come from `createChapterSource()`
  (`src/data/handbookChapters.ts`, which replaces `dicomChapters.ts`). `src/main.tsx` routes `/<book>` and
  `/<book>/N`. `.dicom-prose` is now `.handbook-prose`. The DICOM copy is carried over word for word.
- **`handbooks/docker/`** holds:
  - `book.json` and `contents.md` (6 parts plus a capstone, 19 chapters)
  - a README and the print CSS
  - `WRITERS_BRIEF.md`: the chapter loop (What you see, Under the hood, Lab, In Lumen, How it fails, Evidence,
    Workbook, Answers, Sources), `dkNN-` marker ids, and the Lumen docs site's allowlist

  Chapters 1-3 are written, `status: draft`; the owner reads them before the rest are written. `/writing` lists
  the book; the home page doesn't yet.
- **One source, two sites.** The Lumen docs session (lumen-20) syncs `handbooks/docker/content/chapters/*.md` from
  portfolio `main` into the Lumen docs site, using frontmatter `number`, `slug`, `title`, `objective`, `status`.
  Chapter 1 passed its allowlist and secret scan. Nothing appears on the docs site until this branch is merged.
- Checks:
  - Build, lint and `git diff --check` pass, and the PDF builds.
  - Claims checked against docs.docker.com, the OCI specs and man7, cited per chapter.
  - Lab commands dry-run on this Mac's Docker Desktop (engine 24.0.5).
  - /docker, /docker/1, /docker/3 and /dicom viewed in headless Chrome, in dark and light.
- Not done:
  - A real phone-width view: headless Chrome stops at about 500px, and the 390px iframes rendered blank.
  - Rendering the PDF's pages, since poppler isn't installed.

## DICOM handbook: interactive whole-system figure in Chapter 21 (2026-11-20, released)

- New Figure 21.1 at the start of Chapter 21's "On the wire": the whole planned architecture (EHR, interface engine,
  RIS or broker, ultrasound, gateway, PACS, Lumen exams, ingest, Media, viewer) with five numbered steps listed under it.
- Redrawn as inline SVG from an AI-made PNG the owner supplied. The PNG named a real hospital and a PACS vendor and drew
  the worklist C-FIND from the gateway; the redraw drops the names and has the machine query the RIS or broker.
- Old 21.1 and 21.2 are now 21.2 and 21.3; the old 21.2 figure has its own marker id (`ch21-arrow-b`).
- Interactive: parts of the drawing are `<g class="part" data-part>`; a `<dl class="figure-key">` inside the figure holds
  one entry per part. `enhanceFigures()` in `DicomChapterPage.tsx` makes the parts buttons (click, Enter/Space, Escape)
  and shows only the selected entry; the PDF has no script and prints the whole key. Any other figure can opt in the same way.
- Checked with real clicks and keys in headless Chrome (light and dark) and in the PDF (250 pages). Build and lint pass.
  Pushed with the owner's OK ("do it", answering build-and-push).

## HIPAA page counts fixed (2026-11-18, released)

- The HIPAA handbook was described as 52 pages on the home page and in the /hipaa meta description, while
  `src/data/handbook.ts` said 112. The PDF has 112 pages (PDFKit and Spotlight agree). Both texts now read
  `handbook.pages`, so there is one number. Released at Anthony's instruction ("push it").

## DICOM handbook written in full, read online, /writing page (2026-11-18, released)

- Anthony asked for every lesson to be written ("build out the entire lessons... put it on my website"), with
  diagrams, a robust quality-assurance section, and workbook answers; then for a Writing tab; and authorized the
  push ("push it when they're done", "yes add it in this release").
- Content: 29 chapters in `handbooks/dicom/content/chapters/` (Parts I-VI, new Part VII Quality assurance 24-28,
  capstone 29), 42 inline-SVG diagrams, labs, Workbook + Answers. Drafted by seven writer agents to
  `handbooks/dicom/notes/WRITERS_BRIEF.md`, then fact-checked by three independent reviewers against the current
  DICOM Standard and tool docs; labs were run (Orthanc 24.10.1, DCMTK, pydicom 3.0.1, pynetdicom 3.0.1). All
  chapters stay `status: draft` until Anthony has read them.
- Site: `/dicom/N` renders each chapter from the same Markdown (`src/data/dicomChapters.ts` lazy-loads one chunk
  per chapter; `src/pages/DicomChapterPage.tsx`; prose and diagram styles in `src/index.css` "Step 9"); answers
  start collapsed on the web. `/dicom` links every written chapter. `marked` is now a runtime dependency.
- New `/writing` page (`src/data/writing.ts`, `src/pages/WritingPage.tsx`), "writing" in the story nav; footer and
  classic header collapse the three handbook links into one Writing link; home Writing section ends with
  "See all writing".
- PDF: 248 pages, ~4.2 MB, chapters discovered from the folder (`book.json` no longer lists them).
- Checks: build, lint, diff --check; structural checker over all chapters; pages viewed in the browser (light and
  dark) and headless; PDF pages rendered and inspected.

## DICOM handbook moved into the site (2026-11-18, released)

- Anthony asked for the new DICOM handbook (drafted in a Lumen session, first in a standalone local repo
  `~/Desktop/django-react/dicom-handbook`) to live in this application. Branch `agent/frontend/dicom-handbook`
  (worktree `../portfolio-dicom`), based on `origin/main` `6085cbf`.
- Source: `handbooks/dicom/` (book.json, Markdown chapters, print CSS, README with the ground rules);
  `npm run build:dicom` (`scripts/build-dicom-handbook.mjs`, headless Chrome) writes
  `public/DICOM-for-Medical-Application-Developers.pdf`. New devDependency `marked` 15.0.12 (exact pin).
- `/dicom` page (`src/pages/DicomHandbookPage.tsx`, data `src/data/dicomHandbook.ts`), modelled on `/hipaa`:
  promise, chapter loop, contents with a Draft tag on written chapters, disclaimer, download. Linked from the
  home Writing section ("In progress"), the classic header and the footer (`profileLinks.dicomHandbook`).
- Status: 1 of 24 chapters, and Chapter 1 is a draft still to be rewritten in Anthony's voice (the PDF prints a
  draft notice on it). Anthony authorized the release in this session ("ok push it"), publishing it as an
  open draft; fast-forwarded `main` and pushed. The old standalone repo was moved to the Trash at his request.
- Checks: `npm run build`, `npm run lint`, `git diff --check` pass. Viewed `/dicom` in dark and light at 1470px
  and at 390px (iframe; no horizontal overflow); home Writing section viewed; the PDF serves as application/pdf.
- When a chapter is added: update `handbooks/dicom/content/contents.md`, `book.json` chapters, and the
  `drafted` flag in `src/data/dicomHandbook.ts`, then `npm run build:dicom`.

## Current session — side-scroll home, layout switch, handbook link (2026-10-16, Windows machine)

- **Stale-branch sync:** the side-scroll UI was built uncommitted on `feat/side-scroll-home` from `2b8e0d4` while 23
  commits landed on `origin/main`. Fast-forwarded the branch to `origin/main` `151c8bf` and reapplied the work; the one
  conflict (`src/data/projects.ts`, Gait entry) kept main's copy plus the new `kinds` filter tags. Backup of the
  pre-sync work: `stash@{0}` and the session scratchpad.
- **New home page (default "story" layout):** `SiteNav`, horizontal `StoryScroller` (one continuous line: opening
  scribble → chapters I–IV → close), `WorksSection` with a `kinds` filter. Story copy rewritten with Anthony:
  vascular ultrasound → wanted something new → devCodeCamp year-long bootcamp (started March 16, 2022, ended 2023) →
  self-taught (Stack Overflow, Google, Udemy/YouTube teachers) → building with AI and Foundry. COVID deliberately
  removed at Anthony's request. Timeline titled "the whole journey, at a glance"; AI has no year (none given).
- **Foundry in the story:** "Now" stop lists Foundry first with an F mark traced from the Foundry site favicon.
- **Layout switch:** Story/Classic buttons beside the theme toggle in both layouts (`useHomeLayout`, saved in
  `localStorage` `home-layout`, `?ui=story|classic` links). Classic = the previous home page, unchanged
  (`ClassicHome.tsx`). Sections from Writing down are shared.
- **Opening line:** starts just after "Full-stack software engineer" (measured from the DOM) and draws in after the
  first painted frame; a manual reload starts at the top so it replays (back/forward unaffected).
- **Engineering handbook:** linked as "My engineering handbook" (Writing section entry, footer, Classic header) to
  https://anthony-narine-engineering-handbook.netlify.app (public repo `anthonynarine/engineering-handbook`).
  Anthony was advised to skim its Gait security chapters for confidential material; not reviewed here.
- **Checks:** `npm run build`, `npm run lint`, `git diff --check` pass. Viewed in Chrome (dev server 5174): story and
  classic in light and dark, the switch, reload behaviour, timeline/Now stop, handbook links; 390px checked for the
  switch and story (no horizontal overflow). Classic header's handbook link not visually confirmed.
- **Release authorized:** Anthony said in this session "ok lets make sure it live in production now" — authorizes
  committing, fast-forwarding `main`, pushing, and verifying on anthonynarine.com.
- **Records vs machine:** `AGENTS.md` tool paths are Mac-only; this session ran on Windows (`D:\react-django\...`).
- **Next:** delete `stash@{0}` once production is confirmed; update `.foundry/project/architecture.md` for the new
  home page structure; open decisions below still stand.

## Previous session — Foundry website link (2026-10-10)

- Anthony supplied Foundry's new public website: https://foundry-control-plane.netlify.app/.
- Added it to the Foundry card using the existing “Visit Site” button in `src/data/projects.ts`.
- Fetched origin; `main` and `origin/main` still match. Destination responds HTTP 200.
- `npm run build`, `npm run lint`, and `git diff --check` pass. Reviewed the running Foundry card in light/dark at 1100px; button points to the supplied URL and neither theme has horizontal overflow. Browser automation initially appeared stalled but completed successfully.
- Change committed locally on `agent/frontend/resume-foundry`; no merge, push, or deployment authorized in this session. Next: request release authorization.
- This supersedes next-action item 5 below: the website link has now been added locally.

- **Updated:** 2026-10-10 after release by Moonlight · Portfolio Demo Hub
- **Checked out:** `agent/frontend/resume-foundry`, release `fb979bf` plus this local deployment checkpoint.
- **Live:** anthonynarine.com = `main` / `origin/main` `fb979bf`; Gait card, Foundry résumé entry, and both résumé PDFs deployed and verified.
- **Unpushed:** only this deployment checkpoint on the work branch. Local `main` and `origin/main` match. Working tree clean after checkpoint commit.

## Résumé update (2026-10-10)

- Anthony authorized adding Foundry, emphasizing that it enables him to build independently of language or framework. Added Foundry after EstateIQ, with agent orchestration, evidence gates, and durable Git records; updated summary and skills.
- Aligned résumé Gait wording with its internal-security role and corrected the ATS template’s old Gait URL. Regenerated both public PDFs. Added Mac/Linux Chrome candidates to the generators.
- Verified: `npm run build`, `npm run lint`, `git diff --check`; viewed the running résumé in light and dark themes, with no horizontal overflow at 1100px.
- Release authorized on 2026-10-10; included in the combined portfolio release.
- Installed `chrome-remote-interface` temporarily with `--no-save --package-lock=false`; no dependency manifest or lockfile changes.

## Release authorized (2026-10-10)

- Anthony instructed in this session: “lets release them and update the site”. This authorizes integrating and pushing the combined Gait card and résumé update.
- Release checks: build + lint pass; résumé viewed in light/dark at 1100px; Gait card viewed in light/dark at 390px with no horizontal overflow. Both PDFs regenerated.
- GAIT-13 completion remains unverified; proceeding with the portfolio release under the latest instruction. No changes to Gait/AuthFlow repositories.

## Previous release dependency (superseded for this portfolio release)

1. **GAIT-13** (Gait's Orchestrator, session `django-auth-53`): AuthFlow repositioned from "product for companies"
   to "my internal security system", words only, two passes (public surface, then docs). It needs the human's OK
   typed **in that session** (a relayed OK does not count) and the human's answer on EarlyAccessPage (Moonlight
   suggested removing it). It starts after GAIT-8 merges.
2. **Then ship the Gait card together with GAIT-13:** fetch, integrate the latest `agent/frontend/resume-foundry` branch into `main` with the human’s OK, build +
   lint, push with the human's OK, confirm on anthonynarine.com. The two AuthFlow docs pages the card links to keep
   their titles and addresses (confirmed by Gait's Orchestrator).

## Previous session (2026-10-08/09)

- **Foundry adopted** (prefix PDH, owner `human:anthony`, policy seq 1 on local state branch `cb8048e`). Map in
  `.foundry/project/`. `AGENTS.md` defines Moonrise/Moonset and the rules (fetch first; build + lint + look in light
  and dark; the human's OK before any push). `foundry validate`: 0 errors.
- **Stale-base incident:** this Mac's `main` was 18 commits behind GitHub; first attempt redone on the real `main`.
  Lesson recorded in `AGENTS.md` (fetch first). Old attempt kept as `backup/foundry-on-stale-base`.
- **Foundry is the first featured project (live):** presented as Anthony's custom, language- and provider-agnostic
  tool; no links (private; frontend planned). Four animated, hand-written SVG slides in `public/screenshots/`:
  `foundry-flow` (git graph: how a change ships), `foundry-today` (stats + projects, snapshot of 2026-10-09),
  `foundry-guarantees`, `foundry-endgame` (roadmap). Motion stops under prefers-reduced-motion. In-card animation
  could not be confirmed from the automation tab (Chrome freezes images in hidden tabs); the files animate standalone.
- **Gait card rewritten (unpushed):** "the internal security system I built to protect my own applications". Claims,
  verified: in production Gait protects only itself; Lumen (in development) signs in through Gait with gait-sdk
  (Lumen main: `gait_sdk.authentication.ExternalJWTAuthentication`); its security-check reporting
  (`send_gait_self_check`) is built but not running yet. The Lumen card's identity claims are true and stay.
- **Reported to Moonlight · Foundry** (`foundry-b5`): ORC-019 recurrence in `foundry init` (took the feature branch as
  `main_branch`) and the unquoted `verified.at` date in the FND-2 §3.1 example that `foundry validate` rejects.

## Open decisions (human)

- EarlyAccessPage in AuthFlow: keep or remove (asked in Gait's session).
- OneVOne's repo link (`github.com/anthonynarine/tic_tac_toe`) returns 404 publicly: make public, or remove the link.
- Is the Foundry roadmap (end-game slide) fine to keep public? It is live now.

## Next actions (Moonlight can do these on request)

1. Foundry card phone review remains optional; Gait card checked at 390px in light/dark during release, with no horizontal overflow.
2. Cleanup: remove unused `src/assets/react.svg` / `public/vite.svg`; untrack `tsconfig.tsbuildinfo`.
3. Delete merged local branches: `feature/foundry-currently-building`, `feature/estateiq-featured-project-and-color-accents`
   (merged as PR #1; also on GitHub — deleting that one needs the human's OK), and `backup/foundry-on-stale-base`.
4. Refresh `foundry-today.svg` (numbers, statuses, "Nine days old") whenever the site is updated.
5. When Foundry's frontend exists, add its link to the card.

## Release verification / next Moonrise

- Release `fb979bf` pushed with Anthony’s explicit instruction in this session. Netlify deployed successfully.
- Confirmed the deployed JavaScript includes the new internal-security Gait copy and Foundry’s language-agnostic résumé wording. Both public PDF downloads match local SHA-256 hashes exactly.
- Local preview server on 5174 stopped; no worker agents launched.
- Next Moonrise: fetch first and verify state. The combined portfolio release is complete; GAIT-13 remains owned by Gait’s session and was not verified here. Remaining optional cleanup and open decisions are above.

## Notes

- Lumen's UI dev server holds port 5173 on this Mac; this site runs on 5174 (`npm run dev -- --port 5174`).
- Foundry is not on PATH: `~/Library/Python/3.11/bin/uv run --project ~/Desktop/django-react/foundry foundry <cmd>`.
- Other sessions: Moonlight · Foundry `foundry-b5`; Gait's Orchestrator `django-auth-53`; Lumen `lumen-reports-14`.
