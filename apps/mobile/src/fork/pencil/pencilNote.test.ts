import { describe, expect, it } from "vite-plus/test";

import { pencilNoteImages, pencilNoteMessage, type PencilNote } from "./pencilNote";

const note: PencilNote = {
  id: "note-1",
  viewport: { width: 1180, height: 820 },
  shotUri: "file:///caches/t3-pencil/shot.jpg",
  references: [
    {
      uri: "file:///caches/t3-pencil/snip-a.png",
      sourceUrl: "https://example.com/",
      styles: [{ "font-size": "14px", color: "rgb(0, 0, 0)" }],
      arrow: { x: 640, y: 212.4 },
    },
    {
      uri: "file:///caches/t3-pencil/snip-b.png",
      sourceUrl: "https://example.org/pricing",
      styles: [],
      arrow: null,
    },
  ],
};

const page = { url: "http://localhost:5173/pricing", zoom: 1 };

describe("pencilNoteMessage", () => {
  it("writes the whole note", () => {
    expect(pencilNoteMessage(note, page)).toBe(
      [
        "Pencil annotation from the iPad for http://localhost:5173/pricing (viewport 1180x820).",
        "",
        "Screenshot pencil-page.jpg is attached. It shows the streamed browser with my red ink on top: circles, arrows, strike-throughs and handwritten instructions.",
        "",
        "Reference screenshots from other sites are attached after it. In pencil-page.jpg each one floats over the page as a purple-framed sticker labelled REF n; my ink and arrows show where it applies.",
        '- REF 1 (pencil-ref-1.png): from https://example.com/, its arrow ends near (640, 212) in viewport px. Computed styles of the snipped elements: [{"font-size":"14px","color":"rgb(0, 0, 0)"}]',
        "- REF 2 (pencil-ref-2.png): from https://example.org/pricing. Computed styles of the snipped elements: []",
        "Restyle each target to match its reference's visual style: layout, spacing, typography, shapes, shadows. Keep our content and wording unless the ink says otherwise.",
        "",
        "Find the code that renders what I marked and make the change. The dev server hot-reloads, so don't restart it. I may still control that browser tab. If a preview action is refused, read snapshots or open your own tab.",
      ].join("\n"),
    );
  });

  it("leaves out the reference paragraph when nothing was snipped", () => {
    expect(pencilNoteMessage({ ...note, references: [] }, page).split("\n")).toEqual([
      "Pencil annotation from the iPad for http://localhost:5173/pricing (viewport 1180x820).",
      "",
      "Screenshot pencil-page.jpg is attached. It shows the streamed browser with my red ink on top: circles, arrows, strike-throughs and handwritten instructions.",
      "",
      "Find the code that renders what I marked and make the change. The dev server hot-reloads, so don't restart it. I may still control that browser tab. If a preview action is refused, read snapshots or open your own tab.",
    ]);
  });

  it("reports the viewport and arrow tips in the page's CSS px when the tab is zoomed", () => {
    const lines = pencilNoteMessage(note, { ...page, zoom: 1.25 }).split("\n");
    expect(lines[0]).toBe(
      "Pencil annotation from the iPad for http://localhost:5173/pricing (viewport 944x656).",
    );
    expect(lines[5]).toBe(
      '- REF 1 (pencil-ref-1.png): from https://example.com/, its arrow ends near (512, 170) in viewport px. Computed styles of the snipped elements: [{"font-size":"14px","color":"rgb(0, 0, 0)"}]',
    );
  });
});

describe("pencilNoteImages", () => {
  it("names the files in attachment order, matching the message", () => {
    expect(pencilNoteImages(note)).toEqual([
      { uri: "file:///caches/t3-pencil/shot.jpg", name: "pencil-page.jpg" },
      { uri: "file:///caches/t3-pencil/snip-a.png", name: "pencil-ref-1.png" },
      { uri: "file:///caches/t3-pencil/snip-b.png", name: "pencil-ref-2.png" },
    ]);
  });
});
