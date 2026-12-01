import { describe, expect, it } from "vite-plus/test";

import { pencilNoteImageUris, pencilNoteMessage, type PencilNote } from "./pencilNote";

const note: PencilNote = {
  id: "job-1",
  url: "http://localhost:5173/pricing",
  title: "Pricing",
  viewport: { width: 1180, height: 820 },
  shots: [
    {
      uri: "file:///caches/shot-1.png",
      width: 1180,
      height: 820,
      scrollY: 0,
      target: { selector: "header > nav", label: "Main navigation" },
    },
    { uri: "file:///caches/shot-2.png", width: 1180, height: 820, scrollY: 1204.6, target: null },
  ],
  references: [
    {
      refId: "ref-a",
      uri: "file:///caches/ref-a.png",
      sourceUrl: "https://example.com/",
      styles: [{ "font-size": "14px", color: "rgb(0, 0, 0)" }],
      target: { selector: "button.buy", label: "Buy button" },
    },
  ],
};

describe("pencilNoteMessage", () => {
  it("numbers screenshots and references in attachment order", () => {
    expect(pencilNoteImageUris(note)).toEqual([
      "file:///caches/shot-1.png",
      "file:///caches/shot-2.png",
      "file:///caches/ref-a.png",
    ]);
    const lines = pencilNoteMessage(note).split("\n");
    expect(lines[0]).toBe(
      "Pencil annotation from the iPad for http://localhost:5173/pricing (viewport 1180x820).",
    );
    expect(lines.filter((line) => line.startsWith("- "))).toEqual([
      "- Screenshot 1: page scrolled to y=0; the ink sits on `header > nav` (Main navigation)",
      "- Screenshot 2: page scrolled to y=1205",
      '- REF 1: from https://example.com/, an arrow from it points at `button.buy` (Buy button). Computed styles of the snipped elements: [{"font-size":"14px","color":"rgb(0, 0, 0)"}]',
    ]);
  });

  it("points a single screenshot at its element", () => {
    const [first] = note.shots;
    const message = pencilNoteMessage({ ...note, shots: first ? [first] : [], references: [] });
    expect(message.split("\n").slice(2, 4)).toEqual([
      "Screenshot 1 is attached. The red ink is my markup: circles, arrows, strike-throughs and handwritten instructions.",
      "The ink sits on `header > nav` (Main navigation). That's a hint for where to look, not a limit.",
    ]);
  });
});
