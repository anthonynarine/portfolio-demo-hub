// # Filename: src/data/dicomHandbook.ts

import { chapterCount, type Book, type BookPart } from "./books";
import { createChapterSource } from "./handbookChapters";

/** Planned titles. Keep in step with handbooks/dicom/content/contents.md; which chapters are written comes from the
 * Markdown files themselves. */
const dicomContents: BookPart[] = [
  {
    numeral: "I",
    title: "From the tech's chair",
    chapters: [
      { title: "What happens when you press End Exam" },
      { title: "PACS, modalities, worklists: who's who on an imaging network" },
      { title: "A study's life: order, worklist, scan, send, read, report" },
    ],
  },
  {
    numeral: "II",
    title: "The network",
    chapters: [
      { title: "Application Entities, ports, and the address book" },
      { title: "Associations: the handshake before every image" },
      { title: "SOP classes and transfer syntaxes: agreeing what and how" },
      { title: "C-ECHO, C-STORE, C-FIND, C-MOVE: the four verbs" },
      { title: "Modality Worklist and MPPS: the schedule and the status" },
      { title: "Storage Commitment: “did you really keep it?”" },
    ],
  },
  {
    numeral: "III",
    title: "The data",
    chapters: [
      { title: "Tags, VRs, and the DICOM file" },
      { title: "UIDs: study, series, instance" },
      { title: "Ultrasound images and cine: what a vascular study really contains" },
      { title: "Structured Reports: measurements that travel with the images" },
    ],
  },
  {
    numeral: "IV",
    title: "Security and HIPAA",
    chapters: [
      { title: "Why an AE title is not an identity" },
      { title: "DICOM over TLS and the hospital network" },
      { title: "Gateways: keeping DICOM on the inside" },
      { title: "Tenancy: taking the organization from the connection, never the tags" },
      { title: "De-identification for test data and teaching" },
    ],
  },
  {
    numeral: "V",
    title: "DICOMweb and the cloud",
    chapters: [
      { title: "STOW, WADO, and QIDO: DICOM over HTTPS" },
      { title: "Gateway-to-cloud patterns" },
    ],
  },
  {
    numeral: "VI",
    title: "Case study: Lumen",
    chapters: [
      { title: "Gateway to ingest to storage" },
      { title: "Matching images to exams, and the hold queue" },
      { title: "Testing an imaging integration without a scanner" },
    ],
  },
  {
    numeral: "VII",
    title: "Quality assurance",
    chapters: [
      { title: "What \u201ccorrect\u201d means for an imaging integration" },
      { title: "Conformance and interoperability testing" },
      { title: "Image and data integrity" },
      { title: "Go-live and acceptance testing with a facility" },
      { title: "QA in production" },
    ],
  },
  {
    numeral: "",
    title: "Capstone",
    chapters: [{ title: "Capstone: a study from order to signed report" }],
  },
];

/** The DICOM handbook's source is in handbooks/dicom; `npm run build:dicom` writes the PDF served here. */
export const dicomHandbook: Book = {
  basePath: "/dicom",
  title: "DICOM for Medical Application Developers",
  pageTitle: "DICOM for Medical Application Developers | Anthony Narine",
  pageDescription:
    "A free engineering handbook and workbook on DICOM for developers, written in the open: Application Entities, associations, tags, worklists, gateways, DICOMweb, and the evidence that images land where they belong.",
  intro:
    "For 17 years I pressed End Exam and the images just appeared in PACS. Now I am building the system on the other end of that button. This book is everything you need to know about DICOM to do the same: the network, the data, security, the cloud, and quality assurance, with a lab in every chapter you can run on a laptop.",
  strapline: "Network · Data · Security · Cloud · Integration · Quality assurance",
  edition: "First draft",
  date: "November 2026",
  pdf: "/DICOM-for-Medical-Application-Developers.pdf",
  promise: {
    heading: "Five questions you should be able to answer about any imaging integration.",
    questions: [
      "Who is calling whom?",
      "What is being sent, and in what form?",
      "How does each image find its patient and exam?",
      "Who is allowed to send, and how do we know?",
      "What evidence proves an image landed where it belongs?",
    ],
  },
  loop: ["At the machine", "On the wire", "Lab", "In Lumen", "How it fails", "Evidence"],
  method:
    "It starts where a technologist stands, at the machine, then follows the same moment onto the network. Every chapter has a lab you can run without a scanner, and ends with what can go wrong and how you would prove it works.",
  contentsHeading: "Seven parts and a capstone, twenty-nine chapters.",
  contentsBlurb:
    "Every written chapter can be read here or in the PDF. Lumen, a vascular ultrasound reporting platform, is the running case study: the book ends by bringing a study from the machine into a signed report. Part VII is quality assurance: how you prove the integration is correct before go-live and keep it correct after. Every example uses synthetic data.",
  contents: dicomContents,
  caveats: [
    "This is an educational engineering handbook, published as a first draft that is still being reviewed. It is not a substitute for the DICOM Standard, a vendor's DICOM Conformance Statement, or your organization's PACS, biomedical engineering, and security teams. The DICOM Standard (NEMA PS3) controls wherever this book conflicts with it.",
    "Technical claims are checked against the current edition of the standard and cited at the end of each chapter. Every image and example is synthetic; no patient data appears anywhere.",
  ],
  companion: { title: "HIPAA for Medical Application Developers", href: "/hipaa" },
  closing: {
    heading: "Read it, then run the labs.",
    text: "Every chapter ends with workbook questions and answers. If you work with imaging networks and a chapter gets something wrong, I would genuinely like to hear about it.",
  },
  draftNotice: "Draft: this chapter is still being reviewed. The DICOM Standard controls wherever it disagrees.",
  chapters: createChapterSource(
    "/dicom",
    import.meta.glob<string>("../../handbooks/dicom/content/chapters/*.md", { query: "?raw", import: "default" }),
  ),
};

export const dicomChapterCount = chapterCount(dicomHandbook);
