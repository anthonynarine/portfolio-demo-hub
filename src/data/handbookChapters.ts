// # Filename: src/data/handbookChapters.ts

// A handbook's chapters are the Markdown files in handbooks/<slug>/content/chapters, the same files the PDF is built
// from. Each book globs its own folder (import.meta.glob needs a literal path) and hands the loaders here; every
// chapter becomes its own lazily loaded chunk, so a book's page only knows which numbers exist.

export type ChapterLoaders = Record<string, () => Promise<string>>;

export type LoadedChapter = {
  number: number;
  title: string;
  objective: string;
  draft: boolean;
  markdown: string;
};

export type ChapterSource = {
  /** Chapter numbers that have been written, ascending. */
  writtenChapterNumbers: number[];
  isChapterWritten: (number: number) => boolean;
  chapterPath: (number: number) => string;
  loadChapter: (number: number) => Promise<LoadedChapter | null>;
};

/** `---` frontmatter (flat key: value lines) and the Markdown body; same format as the PDF build. */
function parseChapter(source: string) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error("A chapter must start with --- frontmatter ---");
  const meta = Object.fromEntries(
    match[1].split("\n").map((line) => {
      const at = line.indexOf(":");
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );
  return { meta, body: match[2] };
}

/** `basePath` is the book's route, e.g. "/dicom"; chapter N lives at `${basePath}/N`. */
export function createChapterSource(basePath: string, loaders: ChapterLoaders): ChapterSource {
  const loaderByNumber = new Map<number, () => Promise<string>>(
    Object.entries(loaders).map(([path, load]) => [Number(path.match(/\/(\d+)-[^/]+\.md$/)?.[1]), load]),
  );

  return {
    writtenChapterNumbers: [...loaderByNumber.keys()].filter(Number.isFinite).sort((a, b) => a - b),
    isChapterWritten: (number) => loaderByNumber.has(number),
    chapterPath: (number) => `${basePath}/${number}`,
    async loadChapter(number) {
      const load = loaderByNumber.get(number);
      if (!load) return null;
      const { meta, body } = parseChapter(await load());
      return {
        number,
        title: meta.title ?? "",
        objective: meta.objective ?? "",
        draft: meta.status === "draft",
        markdown: body,
      };
    },
  };
}
