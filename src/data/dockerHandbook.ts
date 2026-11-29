// # Filename: src/data/dockerHandbook.ts

import { chapterCount, type Book, type BookPart } from "./books";
import { createChapterSource } from "./handbookChapters";

/** Planned titles. Keep in step with handbooks/docker/content/contents.md; which chapters are written comes from the
 * Markdown files themselves. */
const dockerContents: BookPart[] = [
  {
    numeral: "I",
    title: "The ideas",
    chapters: [
      { title: "What a container really is" },
      { title: "Images, layers and the build cache" },
      { title: "Docker on a Mac or Windows: the Linux VM and its limits" },
    ],
  },
  {
    numeral: "II",
    title: "Building images",
    chapters: [
      { title: "Reading a Dockerfile line by line" },
      { title: "Multi-stage builds" },
      { title: ".dockerignore, image size, and keeping secrets out of images" },
    ],
  },
  {
    numeral: "III",
    title: "Running a system with Compose",
    chapters: [
      { title: "The compose file as a map: services, ports, networks and DNS" },
      { title: "Start-up order: depends_on, healthchecks and one-shot init containers" },
      { title: "Volumes and bind mounts, and what down -v deletes" },
      { title: "Secrets and environment variables" },
      { title: "Layering compose files: development and production" },
      { title: "A reverse proxy as the single front door" },
    ],
  },
  {
    numeral: "IV",
    title: "Case study: two copies side by side",
    chapters: [
      { title: "Compose projects, names and port clashes" },
      { title: "Adding outside systems: a fake device, a gateway, and mutual TLS" },
    ],
  },
  {
    numeral: "V",
    title: "Operating it",
    chapters: [
      { title: "Debugging: logs, exec, inspect, stats, and “healthy but broken”" },
      { title: "Resource limits and performance on a laptop" },
    ],
  },
  {
    numeral: "VI",
    title: "Leaving the laptop",
    chapters: [
      { title: "Registries and building images in CI" },
      { title: "From Compose to the cloud, and what regulated data adds" },
    ],
  },
  {
    numeral: "",
    title: "Capstone",
    chapters: [{ title: "Rebuild the stack from scratch and prove it works" }],
  },
];

/** The Docker handbook's source is in handbooks/docker; `npm run build:docker` writes the PDF served here. The same
 * chapter files are also rendered by the Lumen docs site. */
export const dockerHandbook: Book = {
  basePath: "/docker",
  title: "Docker and Compose for Application Developers",
  pageTitle: "Docker and Compose for Application Developers | Anthony Narine",
  pageDescription:
    "A free engineering handbook and workbook on Docker and Compose for developers: what a container really is, images and the build cache, Compose networks, volumes and start-up order, and the evidence that a whole stack rebuilds from scratch.",
  intro:
    "Most of us learn Docker by copying commands until the stack comes up. This book is about what those commands actually do. It starts with a single process behind walls and ends with a whole system, a web UI, an API, a database, object storage, a cache and a reverse proxy, that you can tear down and rebuild with confidence. Every chapter has a lab you run on a laptop.",
  strapline: "Containers · Images · Compose · Operations · Cloud",
  edition: "First draft",
  date: "November 2026",
  pdf: "/Docker-and-Compose-for-Application-Developers.pdf",
  promise: {
    heading: "Five questions you should be able to answer about any containerized system.",
    questions: [
      "What is actually running, and where?",
      "What is inside each image, and how was it built?",
      "How do the services find and reach each other?",
      "Where does the data live, and what survives a restart?",
      "What evidence proves the whole stack comes back from scratch?",
    ],
  },
  loop: ["What you see", "Under the hood", "Lab", "In Lumen", "How it fails", "Evidence"],
  method:
    "It starts with what you see in the terminal or Docker Desktop, then opens it up to show the mechanism underneath. Every chapter has a lab with pinned images and a check that proves it worked, and ends with what goes wrong and the commands that show it.",
  contentsHeading: "Six parts and a capstone, nineteen chapters.",
  contentsBlurb:
    "Every written chapter can be read here or in the PDF. The book is generic: it works for any application made of a few services. Lumen, a vascular ultrasound reporting platform that runs as one Compose project, is the worked example in every chapter. Every example uses synthetic data.",
  contents: dockerContents,
  caveats: [
    "This is an educational engineering handbook, published as a first draft that is still being reviewed. It is not a substitute for the Docker documentation, the Compose Specification, the Dockerfile reference, or the OCI specifications, which control wherever this book conflicts with them.",
    "Commands and flags are checked against the official documentation and cited at the end of each chapter, and every lab pins its images to exact tags. Nothing here is legal or compliance advice, and every example uses synthetic data.",
  ],
  companion: { title: "DICOM for Medical Application Developers", href: "/dicom" },
  closing: {
    heading: "Read it, then run the labs.",
    text: "Every chapter ends with workbook questions and answers. If you run containers for a living and a chapter gets something wrong, I would genuinely like to hear about it.",
  },
  draftNotice: "Draft: this chapter is still being reviewed. The official Docker documentation controls wherever it disagrees.",
  chapters: createChapterSource(
    "/docker",
    import.meta.glob<string>("../../handbooks/docker/content/chapters/*.md", { query: "?raw", import: "default" }),
  ),
};

export const dockerChapterCount = chapterCount(dockerHandbook);
