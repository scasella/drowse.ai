import { downloadBlob } from "../download";
import type { CalibrationSpec, CompareSpec, CalibrationReport, ComparisonReport } from "../types";
import { validateStudy, type StudyInput } from "./compareSpec";

export const MAX_REPORT_BYTES = 8 * 1024 * 1024;

export async function readStudyFile(file: File): Promise<string> {
  if (file.size > MAX_REPORT_BYTES) throw new Error("Choose a setup or report under 8 MiB.");
  try { return await file.text(); }
  catch { throw new Error("The browser could not read this file. Save a copy on this device and open it again."); }
}

export function downloadStudy(doc: CompareSpec | CalibrationSpec | ComparisonReport | CalibrationReport): void {
  const spec = "spec" in doc ? doc.spec : doc;
  const name = "cases" in spec ? "calibration" : "comparison";
  const blob = new Blob([JSON.stringify(doc, null, 2) + "\n"], { type: "application/json" });
  downloadBlob(blob, `drowse-${name}-${"spec" in doc ? "report" : "setup"}.json`);
}

// The application/json script is inert, but its closing tag still matters to
// the HTML parser. Never interpolate data into executable code or HTML.
const MARKER = "__DROWSE_STUDY_DATA__";
export function reportDocument(template: string, report: ComparisonReport | CalibrationReport, blind = false): string {
  if (blind) {
    if (!("replies" in report) || !template.includes('<div id="viewer">')) throw new Error("Blind review unavailable.");
    template = template.replace('<div id="viewer">', '<div id="viewer" data-blind>');
  }
  const parts = template.split(MARKER);
  if (parts.length !== 2) throw new Error("The offline report viewer is unavailable. Save JSON instead.");
  return parts[0] + JSON.stringify(report).replaceAll("<", "\\u003c") + parts[1];
}

/** Only load the inputs. Never trust the report's scores, run a saved recipe on open,
 *  or send the file to the server. The engine validates it again when the user runs it. */
export function readSetup(source: string): StudyInput {
  let value: unknown;
  try { value = JSON.parse(source); }
  catch { throw new Error("Choose a JSON setup or report from Compare."); }
  if (value && typeof value === "object" && "spec" in value) {
    if (!("format_version" in value) || value.format_version !== 1) throw new Error("This report version is not supported.");
    value = value.spec;
  }
  return validateStudy(value);
}
