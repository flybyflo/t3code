import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2RunStatus,
} from "@t3tools/contracts";
import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../../i18n/messages";

export type PencilJobState = "waiting" | "working" | "done" | "failed";

/** What `setPencilJobs` paints on the page for one job. */
export interface PencilJobView {
  readonly id: string;
  readonly state: PencilJobState;
  readonly text: string;
}

/**
 * A note the overlay handed over, keyed by the overlay's job id. A sent note keeps the last
 * done or failed view it reached, for when its run drops out of the thread's window.
 */
export type PencilJob =
  | { readonly id: string; readonly phase: "sending" }
  | {
      readonly id: string;
      readonly phase: "sent";
      readonly messageId: string;
      readonly settled?: PencilJobView;
    }
  | { readonly id: string; readonly phase: "failed"; readonly reason: string };

export interface PencilThread {
  readonly runs: ReadonlyArray<
    Pick<OrchestrationV2Run, "id" | "userMessageId" | "status" | "queuePosition">
  >;
  readonly messages: ReadonlyArray<
    Pick<OrchestrationV2ConversationMessage, "runId" | "role" | "text">
  >;
}

const STATE_BY_RUN_STATUS: Record<OrchestrationV2RunStatus, PencilJobState> = {
  queued: "waiting",
  preparing: "working",
  starting: "working",
  running: "working",
  waiting: "working",
  completed: "done",
  interrupted: "failed",
  cancelled: "failed",
  failed: "failed",
  rolled_back: "failed",
};

/** The thread outbox as far as a note cares: what it still holds, and its latest error. */
export interface PencilOutbox {
  readonly queuedMessageIds: ReadonlyArray<string>;
  /** The thread's composer error, which names the message the outbox dropped for good. */
  readonly error: { readonly messageId: string | null; readonly message: string } | undefined;
}

const MAX_TEXT_LENGTH = 140;

const isSettled = (view: PencilJobView) => view.state === "done" || view.state === "failed";

/** Each job's state, read from the run that took its message, else from the outbox. */
export function pencilJobViews(
  input: {
    readonly jobs: ReadonlyArray<PencilJob>;
    readonly thread: PencilThread | null;
    readonly outbox: PencilOutbox;
  },
  resolve: MessageResolver = m,
): ReadonlyArray<PencilJobView> {
  const { thread, outbox } = input;
  return input.jobs.map((job): PencilJobView => {
    if (job.phase === "sending") {
      return { id: job.id, state: "waiting", text: resolve(msg("Sending…")) };
    }
    if (job.phase === "failed") {
      return { id: job.id, state: "failed", text: job.reason };
    }
    const run = thread?.runs.find((candidate) => candidate.userMessageId === job.messageId);
    if (run === undefined) {
      if (job.settled !== undefined) return job.settled;
      // A retryable failure leaves the message queued; only a dropped one has failed.
      const { error } = outbox;
      if (
        error !== undefined &&
        error.messageId === job.messageId &&
        !outbox.queuedMessageIds.includes(job.messageId)
      ) {
        return { id: job.id, state: "failed", text: error.message };
      }
      return { id: job.id, state: "waiting", text: resolve(msg("Waiting for the agent.")) };
    }
    const state = STATE_BY_RUN_STATUS[run.status];
    const reply = thread?.messages.findLast(
      (message) =>
        message.runId === run.id &&
        message.role === "assistant" &&
        firstSentence(message.text) !== "",
    );
    const replyText = reply === undefined ? "" : firstSentence(reply.text);
    switch (state) {
      case "waiting":
        return {
          id: job.id,
          state,
          text:
            (run.queuePosition ?? 1) <= 1
              ? resolve(msg("Next up. Goes out when the agent is free."))
              : resolve(msg("#{position} in the queue.", { position: run.queuePosition ?? 1 })),
        };
      case "working":
        return { id: job.id, state, text: replyText || resolve(msg("The agent is on it.")) };
      case "done":
        return { id: job.id, state, text: replyText || resolve(msg("Done.")) };
      case "failed":
        return {
          id: job.id,
          state,
          text:
            run.status === "failed"
              ? resolve(msg("The agent's turn failed."))
              : resolve(msg("The agent stopped before finishing.")),
        };
    }
  });
}

/**
 * The jobs with each sent note's latest done or failed view recorded, or null when nothing
 * changed. `views` come from `pencilJobViews`, matched by job id.
 */
export function settlePencilJobs(
  jobs: ReadonlyArray<PencilJob>,
  views: ReadonlyArray<PencilJobView>,
): ReadonlyArray<PencilJob> | null {
  const viewsById = new Map(views.map((view) => [view.id, view]));
  let changed = false;
  const next = jobs.map((job): PencilJob => {
    const view = viewsById.get(job.id);
    if (job.phase !== "sent" || view === undefined || !isSettled(view)) return job;
    if (job.settled?.state === view.state && job.settled.text === view.text) return job;
    changed = true;
    return { ...job, settled: view };
  });
  return changed ? next : null;
}

const SENTENCE_ENDS = new Set([".", "!", "?"]);

/** The first sentence of the first non-empty line, cut to fit the pill. */
export function firstSentence(text: string): string {
  const line =
    text
      .split("\n")
      .map((candidate) => candidate.trim())
      .find((candidate) => candidate !== "") ?? "";
  let end = line.length;
  for (let index = 0; index < line.length - 1; index += 1) {
    if (SENTENCE_ENDS.has(line.charAt(index)) && line.charAt(index + 1) === " ") {
      end = index + 1;
      break;
    }
  }
  const sentence = line.slice(0, end);
  return sentence.length <= MAX_TEXT_LENGTH
    ? sentence
    : `${sentence.slice(0, MAX_TEXT_LENGTH - 1).trimEnd()}…`;
}
