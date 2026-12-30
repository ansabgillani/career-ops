import fs from "node:fs";
import { findReportFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { htmlText, renderBlocks } from "@/lib/cv-studio/html-blocks.mjs";
import { coreModule, type StudioLoad } from "@/lib/cv-studio/server";
import { resolveStudio, type StudioEdits } from "@/lib/cv-studio/studio.mjs";
import { readPdf, type PdfReading } from "./read-cv.mjs";
import { checkReading, linesOf, scan } from "./scan.mjs";

type Keywords = {
  extractKeywords: (report: string) => string[];
  keywordCount: (keyword: string, text: string) => number;
  countOccurrences: (term: string, text: string) => number;
};
type Vendor = { atsVendorOf: (url: string) => string | null };

export type AtsScan = ReturnType<typeof scan> & { changed: boolean };
export type AtsSummary = { missing: string[]; problems: string[] };

const stamp = (file: string) => {
  const s = fs.statSync(file);
  return `${file}:${s.mtimeMs}:${s.size}`;
};

// A PDF is read once and again only when the file changes.
const readings = new Map<string, { at: string; reading: PdfReading }>();
async function readingOf(file: string): Promise<PdfReading> {
  const at = stamp(file);
  const known = readings.get(file);
  if (known?.at === at) return known.reading;
  const reading = await readPdf(fs.readFileSync(file));
  readings.set(file, { at, reading });
  return reading;
}

/** The HTML a CV PDF was printed from sits beside it. */
function htmlBeside(pdf: string) {
  const file = pdf.replace(/\.pdf$/i, ".html");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

const visibleText = (html: string) => htmlText(html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ""));

/** Scan the CV the Studio shows. Fields come from the PDF on disk, keywords and scores from the edits on screen. */
export async function scanStudio(load: Extract<StudioLoad, { ok: true }>, edits: StudioEdits): Promise<AtsScan | null> {
  const pdf = await pdfPathStatusForReport(load.reportNum);
  const reportFile = findReportFile(load.reportNum);
  if (pdf.status !== "found" || !reportFile) return null;
  const report = fs.readFileSync(reportFile, "utf8");
  const km = await coreModule<Keywords>("keyword-match");
  const { atsVendorOf } = await coreModule<Vendor>("ats-vendor");
  const { view, added, tags, coverage } = resolveStudio(load.doc, edits);
  const screen = renderBlocks(load.tree, view, { added, tags });
  const text = visibleText(screen);
  const printed = htmlBeside(pdf.path);
  const changed = printed !== "" && visibleText(printed) !== text;
  return {
    ...scan({
      pdf: await readingOf(pdf.path),
      html: printed,
      report,
      vendor: atsVendorOf(/\*\*URL:\*\*\s*<?(https?:\/\/[^\s>)]+)/.exec(report)?.[1] ?? ""),
      coverage,
      exact: coverage.present.filter((k) => km.countOccurrences(k, text) > 0).length,
      keywordCount: km.keywordCount,
      screen: changed ? linesOf(screen) : null,
    }),
    changed,
  };
}

const summaries = new Map<string, { at: string; summary: AtsSummary }>();

/** The short result the pipeline list shows, from the PDF that would be sent. Null when there is none. */
export async function scanSummary(reportNum: string): Promise<AtsSummary | null> {
  const pdf = await pdfPathStatusForReport(reportNum);
  const reportFile = findReportFile(reportNum);
  if (pdf.status !== "found" || !reportFile) return null;
  const at = `${stamp(pdf.path)}|${stamp(reportFile)}`;
  const known = summaries.get(reportNum);
  if (known?.at === at) return known.summary;
  const km = await coreModule<Keywords>("keyword-match");
  const reading = await readingOf(pdf.path);
  // Words split over two lines at a hyphen are one word again.
  const text = reading.text.replace(/-\n/g, "-");
  const summary = {
    missing: km.extractKeywords(fs.readFileSync(reportFile, "utf8")).filter((k) => km.keywordCount(k, text) === 0),
    problems: checkReading(reading, htmlBeside(pdf.path)).fields.filter((f) => !f.ok).map((f) => `${f.label}: ${f.note}`),
  };
  summaries.set(reportNum, { at, summary });
  return summary;
}
