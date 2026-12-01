import { MessageId, RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  pencilJobViews,
  settlePencilJobs,
  type PencilJob,
  type PencilOutbox,
  type PencilThread,
} from "./pencilJobs";

const run = (
  status: PencilThread["runs"][number]["status"],
  queuePosition: number | null = null,
): PencilThread["runs"][number] => ({
  id: RunId.make("run-note"),
  userMessageId: MessageId.make("message-note"),
  status,
  queuePosition,
});

const reply = (text: string): PencilThread["messages"][number] => ({
  runId: RunId.make("run-note"),
  role: "assistant",
  text,
});

const SENT_AT = 1_000_000;
const sent: ReadonlyArray<PencilJob> = [
  { id: "note", phase: "sent", messageId: "message-note", sentAt: SENT_AT },
];
const idle: PencilOutbox = { queuedMessageIds: [], error: undefined };

const views = (
  thread: PencilThread | null,
  outbox: PencilOutbox = idle,
  jobs: ReadonlyArray<PencilJob> = sent,
  now = SENT_AT,
) => pencilJobViews({ jobs, thread, outbox, now });

describe("pencilJobViews", () => {
  it("follows the run that took the note from queue to result", () => {
    expect(views({ runs: [], messages: [] })).toEqual([
      { id: "note", state: "waiting", text: "Waiting for the agent." },
    ]);
    expect(views({ runs: [run("queued", 3)], messages: [] })).toEqual([
      { id: "note", state: "waiting", text: "#3 in the queue." },
    ]);
    expect(
      views({
        runs: [run("running")],
        messages: [
          reply("Looking at the header first. Then the nav."),
          reply("\n\nMoving the logo left! It sits in `Header.tsx`."),
          reply(""),
        ],
      }),
    ).toEqual([{ id: "note", state: "working", text: "Moving the logo left!" }]);
    expect(
      views({
        runs: [run("completed")],
        messages: [reply("Made the button blue. Ran the tests.")],
      }),
    ).toEqual([{ id: "note", state: "done", text: "Made the button blue." }]);
    expect(views({ runs: [run("interrupted")], messages: [] })).toEqual([
      { id: "note", state: "failed", text: "The agent stopped before finishing." },
    ]);
  });

  it("cuts a long first sentence to fit the pill and reports a failed send as is", () => {
    const [working] = views({
      runs: [run("running")],
      messages: [reply(`${"word ".repeat(40)}end. Next.`)],
    });
    expect(working?.text.length).toBe(140);
    expect(working?.text.endsWith("word…")).toBe(true);
    expect(views(null, idle, [{ id: "note", phase: "failed", reason: "Disk full." }])).toEqual([
      { id: "note", state: "failed", text: "Disk full." },
    ]);
  });

  it("fails a note the outbox dropped and keeps waiting while it retries", () => {
    const empty = { runs: [], messages: [] };
    const error = { messageId: "message-note", message: "The model is not available." };
    expect(views(empty, { queuedMessageIds: [], error })).toEqual([
      { id: "note", state: "failed", text: "The model is not available." },
    ]);
    expect(views(empty, { queuedMessageIds: ["message-note"], error })).toEqual([
      { id: "note", state: "waiting", text: "Waiting for the agent." },
    ]);
    expect(
      views(empty, { queuedMessageIds: [], error: { messageId: "other", message: "Nope." } }),
    ).toEqual([{ id: "note", state: "waiting", text: "Waiting for the agent." }]);
  });

  it("fails a note that left the outbox without a run once the grace window passes", () => {
    const empty = { runs: [], messages: [] };
    const later = SENT_AT + 30_000;
    expect(views(empty, idle, sent, later - 1)).toEqual([
      { id: "note", state: "waiting", text: "Waiting for the agent." },
    ]);
    expect(views(empty, idle, sent, later)).toEqual([
      { id: "note", state: "failed", text: "Not delivered." },
    ]);
    expect(
      views(empty, { queuedMessageIds: ["message-note"], error: undefined }, sent, later),
    ).toEqual([{ id: "note", state: "waiting", text: "Waiting for the agent." }]);
    expect(views(null, idle, sent, later)).toEqual([
      { id: "note", state: "waiting", text: "Waiting for the agent." },
    ]);
    expect(views({ runs: [run("queued", 2)], messages: [] }, idle, sent, later)).toEqual([
      { id: "note", state: "waiting", text: "#2 in the queue." },
    ]);
  });
});

describe("settlePencilJobs", () => {
  it("keeps a finished note's result after its run leaves the thread window", () => {
    const finished = { runs: [run("completed")], messages: [reply("Made the button blue.")] };
    const settled = settlePencilJobs(sent, views(finished));
    expect(settled).toEqual([
      {
        id: "note",
        phase: "sent",
        messageId: "message-note",
        sentAt: SENT_AT,
        settled: { id: "note", state: "done", text: "Made the button blue." },
      },
    ]);
    const jobs = settled ?? sent;
    expect(settlePencilJobs(jobs, views(finished, idle, jobs))).toBeNull();
    expect(views({ runs: [], messages: [] }, idle, jobs)).toEqual([
      { id: "note", state: "done", text: "Made the button blue." },
    ]);
    expect(views({ runs: [run("failed")], messages: [] }, idle, jobs)).toEqual([
      { id: "note", state: "failed", text: "The agent's turn failed." },
    ]);
  });

  it("keeps a dropped note failed after the composer error is dismissed", () => {
    const empty = { runs: [], messages: [] };
    const outbox = { queuedMessageIds: [], error: { messageId: "message-note", message: "Gone." } };
    const jobs = settlePencilJobs(sent, views(empty, outbox)) ?? sent;
    expect(views(empty, idle, jobs)).toEqual([{ id: "note", state: "failed", text: "Gone." }]);
  });

  it("leaves waiting and working notes alone", () => {
    expect(settlePencilJobs(sent, views({ runs: [run("running")], messages: [] }))).toBeNull();
  });
});
