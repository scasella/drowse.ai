/// <reference types="vite/client" />
import { mount } from "svelte";
import "@stdlogits/logprob/logprob.css";
import "../lib/style/global.css";
import "../lib/compare/results.css";
import Demo from "./Demo.svelte";
import Report from "./Report.svelte";

const target = document.getElementById("viewer")!;
const data = document.getElementById("report-data")?.textContent;
if (data?.startsWith("{")) {
  try {
    const report = JSON.parse(data);
    target.textContent = "";
    if (target.hasAttribute("data-demo")) {
      mount(Demo, { target, props: { comparison: report.comparison, calibration: report.calibration, root: target.dataset.root! } });
    } else {
      if (report.format_version !== 1) throw new Error("Invalid format");
      mount(Report, { target, props: { report, blind: target.hasAttribute("data-blind") } });
    }
  } catch {
    target.textContent = "This report is incomplete or uses a different format.";
  }
}
