// # Filename: src/data/books.ts

import type { ChapterSource } from "./handbookChapters";

export type BookPart = {
  numeral: string;
  title: string;
  chapters: { title: string }[];
};

/** Everything the shared landing page (BookPage) and chapter page (BookChapterPage) need to present one handbook.
 * The book's source is handbooks/<slug>; `npm run build:<slug>` writes the PDF served here. */
export type Book = {
  /** Route, e.g. "/dicom". */
  basePath: string;
  title: string;
  pageTitle: string;
  pageDescription: string;
  /** The opening paragraph under the title. */
  intro: string;
  strapline: string;
  edition: string;
  date: string;
  pdf: string;
  promise: { heading: string; questions: string[] };
  loop: string[];
  method: string;
  contentsHeading: string;
  contentsBlurb: string;
  /** Planned titles. Keep in step with handbooks/<slug>/content/contents.md; which chapters are written comes from
   * the Markdown files themselves. */
  contents: BookPart[];
  /** "Before you rely on it" paragraphs. */
  caveats: string[];
  companion?: { title: string; href: string };
  closing: { heading: string; text: string };
  /** Shown on a chapter with `status: draft`. */
  draftNotice: string;
  chapters: ChapterSource;
};

/** Chapters are numbered continuously across parts; precompute each part's first chapter number. */
export const numberedContents = (book: Book) =>
  book.contents.map((part, index) => ({
    ...part,
    firstChapter:
      book.contents.slice(0, index).reduce((total, previous) => total + previous.chapters.length, 0) + 1,
  }));

export const chapterCount = (book: Book) => book.contents.reduce((total, part) => total + part.chapters.length, 0);

/** The planned title of chapter `number` (1-based), or "" if there is none. */
export const chapterTitle = (book: Book, number: number) =>
  book.contents.flatMap((part) => part.chapters)[number - 1]?.title ?? "";
