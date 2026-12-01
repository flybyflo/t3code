import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2Run,
  OrchestrationV2RunStatus,
} from "@t3tools/contracts";
import { msg } from "gt-react-native";

import { m, type MessageResolver } from "../../i18n/messages";

/** A note the overlay handed over, keyed by the overlay's job id. */
export type PencilJob =
  | { readonly id: string; readonly phase: "sending" }
  | { readonly id: string; readonly phase: "sent"; readonly messageId: string }
  | { readonly id: string; readonly phase: "failed"; readonly reason: string };

export type PencilJobState = "waiting" | "working" | "done" | "failed";

/** What `setPencilJobs` paints on the page for one job. */
export interface PencilJobView {
  readonly id: string;
  readonly state: PencilJobState;
  readonly text: string;
}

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

const MAX_TEXT_LENGTH = 140;

/** Each job's state, read from the run that took its message. */
export function pencilJobViews(
  jobs: ReadonlyArray<PencilJob>,
  thread: PencilThread | null,
  resolve: MessageResolver = m,
): ReadonlyArray<PencilJobView> {
  return jobs.map((job): PencilJobView => {
    if (job.phase === "sending") {
      return { id: job.id, state: "waiting", text: resolve(msg("Sending…")) };
    }
    if (job.phase === "failed") {
      return { id: job.id, state: "failed", text: job.reason };
    }
    const run = thread?.runs.find((candidate) => candidate.userMessageId === job.messageId);
    if (run === undefined) {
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
