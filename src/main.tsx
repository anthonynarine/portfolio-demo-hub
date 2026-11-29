import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import ResumePage from './pages/ResumePage'
import HandbookPage from './pages/HandbookPage'
import BookPage from './pages/BookPage'
import WritingPage from './pages/WritingPage'
import type { Book } from './data/books'
import { dicomHandbook } from './data/dicomHandbook'
import { dockerHandbook } from './data/dockerHandbook'

// A chapter page carries the Markdown renderer, so it loads only when a chapter is opened.
const BookChapterPage = lazy(() => import('./pages/BookChapterPage'))

// # Step 2: minimal pathname routing (a couple of extra routes don't warrant a router library)
const path = window.location.pathname.replace(/\/+$/, "") || "/";
const ROUTES: Record<string, typeof App> = {
  "/resume": ResumePage,
  "/hipaa": HandbookPage,
  "/writing": WritingPage,
};
const BOOKS: Book[] = [dicomHandbook, dockerHandbook];

// "/dicom" is a book's landing page, "/dicom/7" one of its chapters.
const bookMatch = path.match(/^(\/[a-z-]+)(?:\/(\d{1,2}))?$/);
const book = bookMatch ? BOOKS.find((candidate) => candidate.basePath === bookMatch[1]) : undefined;
const chapter = book && bookMatch?.[2] ? Number(bookMatch[2]) : null;
const Page = ROUTES[path] ?? App;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {book && chapter ? (
      <Suspense fallback={null}>
        <BookChapterPage book={book} number={chapter} />
      </Suspense>
    ) : book ? (
      <BookPage book={book} />
    ) : (
      <Page />
    )}
  </StrictMode>,
)
