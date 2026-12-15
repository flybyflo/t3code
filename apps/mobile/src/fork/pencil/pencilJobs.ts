import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2RunStatus,
} from "@t3tools/contracts";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";

type PencilJobState = "waiting" | "working" | "done" | "failed";

export interface PencilJobView {
  readonly id: string;
  readonly state: PencilJobState;
  readonly text: string;
}

export type PencilJob =
  | { readonly id: string; readonly phase: "sending" }
  | {
      readonly id: string;
      readonly phase: "sent";
      readonly messageId: string;
      readonly sentAt: number;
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

export interface PencilOutbox {
  readonly queuedMessageIds: ReadonlyArray<string>;
  readonly error: { readonly messageId: string | null; readonly message: string } | undefined;
}

const MAX_TEXT_LENGTH = 140;

/** How long a sent note may be out of the outbox with no run before it counts as lost. */
export const PENCIL_DELIVERY_GRACE_MS = 30_000;

const isSettled = (view: PencilJobView) => view.state === "done" || view.state === "failed";

export function pencilJobViews(
  input: {
    readonly jobs: ReadonlyArray<PencilJob>;
    readonly thread: PencilThread | null;
    readonly outbox: PencilOutbox;
    readonly now: number;
  },
  resolve: MessageResolver = mSource,
): ReadonlyArray<PencilJobView> {
  const { thread, outbox } = input;
  const queuedMessageIds = new Set(outbox.queuedMessageIds);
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
      const { error } = outbox;
      const queued = queuedMessageIds.has(job.messageId);
      if (!queued && error !== undefined && error.messageId === job.messageId) {
        return { id: job.id, state: "failed", text: error.message };
      }
      if (!queued && thread !== null && input.now - job.sentAt >= PENCIL_DELIVERY_GRACE_MS) {
        return { id: job.id, state: "failed", text: resolve(msg("Not delivered.")) };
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
              : resolve(msg`#${{ position: run.queuePosition ?? 1 }} in the queue.`),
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

function firstSentence(text: string): string {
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
