import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { careerOpsRoot, pdfPathStatusForReport, readApplications } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { reportNumberFromCell } from "./cv-selection.mjs";
import { uploadNameForCv } from "./cv";

/**
 * ~/Desktop/Apply Now has one folder per company with that job's CV and cover
 * letter, so the file is easy to find in a job site's attach window. Making a
 * CV for one job never touches another job's folder. The app only replaces
 * copies it made and that are unchanged since; apply-now.json records them.
 */

/** Keyed by "Folder/File.pdf". */
type Copies = Record<string, { report: number; sha: string }>;
export type ApplyNow = { folder: string; files: string[] };

const home = () => path.join(os.homedir(), "Desktop", "Apply Now");
const stateFile = () => path.join(careerOpsRoot(), ".career-ops-web", "apply-now.json");
const hash = (data: Buffer) => crypto.createHash("sha256").update(data).digest("hex");

function hashOnDisk(rel: string): string | null {
  try {
    return hash(fs.readFileSync(path.join(home(), rel)));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** The app's copies that are still on disk and unchanged. */
function ourCopies(): Copies {
  let saved: Copies;
  try {
    saved = JSON.parse(fs.readFileSync(stateFile(), "utf8")).copies ?? {};
  } catch {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved).filter(([rel, c]) => /^[^/\\]+\/[^/\\]+$/.test(rel) && !/(^|\/)\.\.?(\/|$)/.test(rel) && hashOnDisk(rel) === c?.sha),
  );
}

/** The job's own files, found by report number only. A guess by company could attach another role's CV. */
async function sources(report: number): Promise<{ name: string; data: Buffer }[]> {
  const found = [];
  for (const kind of ["cv", "cover"] as const) {
    const hit = await pdfPathStatusForReport(String(report), kind);
    if (hit.status === "found") found.push({ name: uploadNameForCv({ report: String(report), kind }), data: fs.readFileSync(hit.path) });
    else if (kind === "cv") return [];
  }
  return found;
}

function companyFolder(report: number): string {
  const row = readApplications().find((a) => reportNumberFromCell(a.report) === report);
  const name = (row?.company ?? "").replace(/[/\\:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  return name || `Job ${report}`;
}

/** Where this job's current files are in Apply Now, or null when they are missing or out of date. */
export async function readApplyNow(report: number): Promise<ApplyNow | null> {
  const wanted = await sources(report);
  const mine = Object.entries(ourCopies()).filter(([, c]) => c.report === report);
  const upToDate = wanted.length > 0 && wanted.every((w) => mine.some(([rel, c]) => path.posix.basename(rel) === w.name && c.sha === hash(w.data)));
  return upToDate ? { folder: path.posix.dirname(mine[0][0]), files: wanted.map((w) => w.name) } : null;
}

export async function fillApplyNow(report: number): Promise<{ ok: true; state: ApplyNow | null } | { ok: false; error: string }> {
  const wanted = await sources(report);
  if (!wanted.length) return { ok: false, error: "No saved CV is linked to this job. Generate it, or save it in CV Studio, then try again." };
  try {
    const ours = ourCopies();
    // Two jobs with the same title at one company would share a file name, so the second gets its own folder.
    const base = companyFolder(report);
    const taken = wanted.some((w) => (ours[`${base}/${w.name}`]?.report ?? report) !== report);
    const folder = taken ? `${base} ${report}` : base;
    const next: Copies = Object.fromEntries(wanted.map((w) => [`${folder}/${w.name}`, { report, sha: hash(w.data) }]));
    for (const [rel, copy] of Object.entries(next)) {
      const there = hashOnDisk(rel);
      if (there && there !== copy.sha && !ours[rel]) return { ok: false, error: `${rel} in Apply Now was changed or added by hand. Move or delete it, then try again.` };
    }
    fs.mkdirSync(path.join(home(), folder), { recursive: true });
    const others = Object.fromEntries(Object.entries(ours).filter(([, c]) => c.report !== report));
    // Recorded before the copies are written, so a failed write leaves nothing the app does not know about.
    atomicWrite(stateFile(), JSON.stringify({ copies: { ...others, ...next } }));
    for (const w of wanted) fs.writeFileSync(path.join(home(), folder, w.name), w.data);
    // This job's earlier copies under another name, for example after its title changed.
    for (const [rel, c] of Object.entries(ours)) if (c.report === report && !next[rel]) fs.rmSync(path.join(home(), rel));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES") return { ok: false, error: "macOS did not let the app write to your Desktop. Allow it in System Settings, Privacy & Security, Files and Folders." };
    return { ok: false, error: `Could not fill the Apply Now folder: ${(err as Error).message}` };
  }
  return { ok: true, state: await readApplyNow(report) };
}

/** After a CV or cover letter is saved. A problem here must not fail the save; the page then shows the button. */
export async function autoFillApplyNow(report: number): Promise<void> {
  try {
    const result = await fillApplyNow(report);
    if (!result.ok) console.warn(`apply-now: ${result.error}`);
  } catch (err) {
    console.warn(`apply-now: ${(err as Error).message}`);
  }
}
