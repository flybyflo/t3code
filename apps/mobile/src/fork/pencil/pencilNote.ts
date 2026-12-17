export interface PencilNote {
  readonly id: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly shotUri: string;
  readonly references: ReadonlyArray<{
    readonly uri: string;
    readonly sourceUrl: string;
    readonly styles: ReadonlyArray<Readonly<Record<string, string>>>;
    readonly arrow: { readonly x: number; readonly y: number } | null;
  }>;
}

export interface PencilPage {
  readonly url: string;
  readonly zoom: number;
}

const PAGE_IMAGE_NAME = "pencil-page.jpg";

const referenceImageName = (index: number) => `pencil-ref-${index + 1}.png`;

export function pencilNoteImages(note: PencilNote) {
  return [
    { uri: note.shotUri, name: PAGE_IMAGE_NAME },
    ...note.references.map((ref, index) => ({ uri: ref.uri, name: referenceImageName(index) })),
  ];
}

// Agent-facing text stays English. The first line is what the `ipad` skill keys on.
export function pencilNoteMessage(note: PencilNote, page: PencilPage): string {
  const cssPx = (streamPx: number) => Math.round(streamPx / page.zoom);
  const lines = [
    `Pencil annotation from the iPad for ${page.url} (viewport ${cssPx(note.viewport.width)}x${cssPx(note.viewport.height)}).`,
    "",
    `Screenshot ${PAGE_IMAGE_NAME} is attached. It shows the streamed browser with my red ink on top: circles, arrows, strike-throughs and handwritten instructions.`,
  ];
  if (note.references.length > 0) {
    lines.push(
      "",
      `Reference screenshots from other sites are attached after it. In ${PAGE_IMAGE_NAME} each one floats over the page as a purple-framed sticker labelled REF n; my ink and arrows show where it applies.`,
    );
    note.references.forEach((ref, index) => {
      const arrow = ref.arrow
        ? `, its arrow ends near (${cssPx(ref.arrow.x)}, ${cssPx(ref.arrow.y)}) in viewport px`
        : "";
      lines.push(
        `- REF ${index + 1} (${referenceImageName(index)}): from ${ref.sourceUrl}${arrow}. Computed styles of the snipped elements: ${JSON.stringify(ref.styles)}`,
      );
    });
    lines.push(
      "Restyle each target to match its reference's visual style: layout, spacing, typography, shapes, shadows. Keep our content and wording unless the ink says otherwise.",
    );
  }
  lines.push(
    "",
    "Find the code that renders what I marked and make the change. The dev server hot-reloads, so don't restart it. I may still control that browser tab. If a preview action is refused, read snapshots or open your own tab.",
  );
  return lines.join("\n");
}
