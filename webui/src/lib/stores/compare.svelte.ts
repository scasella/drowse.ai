// The model has one owner at a time. Route changes keep a study alive. Stopping it
// cancels only its own stream and never calls the chat's global Stop.
import { userFacingError } from "../runtime/userFacingError";
import { genStatus } from "./chat.svelte";
import { manifoldJobs } from "./manifoldJobs.svelte";
import { goto, route } from "./rooms.svelte";
import { pushToast } from "./toasts.svelte";
import type { Mode, Starter } from "../compare/study";

export const studyJob = $state<{
  mode: Mode | null;
  message: string;
  error: string;
}>({ mode: null, message: "", error: "" });

let owner: AbortController | null = null;

export function creating(): boolean {
  return !!manifoldJobs.current && ["running", "waiting", "cancelling"].includes(manifoldJobs.current.status);
}

export function stopStudy(): void {
  owner?.abort();
}

export async function runStudy<T>(
  mode: Mode,
  job: (progress: (message: string) => void, signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  if (genStatus.active || owner || creating()) return null;
  const control = new AbortController();
  owner = control;
  studyJob.mode = mode;
  studyJob.error = "";
  studyJob.message = "Waiting for the model…";
  try {
    const report = await job(message => {
      if (owner === control && !control.signal.aborted) studyJob.message = message;
    }, control.signal);
    if (control.signal.aborted) return null;
    if (route.room !== "compare") pushToast("Results are ready in Compare.");
    return report;
  } catch (error) {
    if (!control.signal.aborted) {
      studyJob.error = userFacingError(error);
      if (route.room !== "compare") pushToast(studyJob.error, { kind: "error" });
    }
    return null;
  } finally {
    owner = null;
    studyJob.mode = null;
    studyJob.message = control.signal.aborted ? "Stopped. No partial results were saved." : "";
  }
}

export type ReplyLaunch =
  | { kind: "starter"; example: Starter }
  | { kind: "rack"; prompt?: string }
  | { kind: "recipe"; steering: string; instruction?: string | null; prompt?: string };

export function openComparison(launch: ReplyLaunch): void {
  goto("compare", "replies", studyJob.mode ? null : launch);
}
