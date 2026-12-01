import { MessageId, RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { pencilJobViews, type PencilThread } from "./pencilJobs";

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

const sent = [{ id: "note", phase: "sent" as const, messageId: "message-note" }];

describe("pencilJobViews", () => {
  it("follows the run that took the note from queue to result", () => {
    expect(pencilJobViews(sent, { runs: [], messages: [] })).toEqual([
      { id: "note", state: "waiting", text: "Waiting for the agent." },
    ]);
    expect(pencilJobViews(sent, { runs: [run("queued", 3)], messages: [] })).toEqual([
      { id: "note", state: "waiting", text: "#3 in the queue." },
    ]);
    expect(
      pencilJobViews(sent, {
        runs: [run("running")],
        messages: [
          reply("Looking at the header first. Then the nav."),
          reply("\n\nMoving the logo left! It sits in `Header.tsx`."),
          reply(""),
        ],
      }),
    ).toEqual([{ id: "note", state: "working", text: "Moving the logo left!" }]);
    expect(
      pencilJobViews(sent, {
        runs: [run("completed")],
        messages: [reply("Made the button blue. Ran the tests.")],
      }),
    ).toEqual([{ id: "note", state: "done", text: "Made the button blue." }]);
    expect(pencilJobViews(sent, { runs: [run("interrupted")], messages: [] })).toEqual([
      { id: "note", state: "failed", text: "The agent stopped before finishing." },
    ]);
  });

  it("cuts a long first sentence to fit the pill and reports a failed send as is", () => {
    const [working] = pencilJobViews(sent, {
      runs: [run("running")],
      messages: [reply(`${"word ".repeat(40)}end. Next.`)],
    });
    expect(working?.text.length).toBe(140);
    expect(working?.text.endsWith("word…")).toBe(true);
    expect(pencilJobViews([{ id: "note", phase: "failed", reason: "Disk full." }], null)).toEqual([
      { id: "note", state: "failed", text: "Disk full." },
    ]);
  });
});
