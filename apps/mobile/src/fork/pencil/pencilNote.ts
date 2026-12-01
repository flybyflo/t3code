export interface PencilTarget {
  readonly selector: string;
  readonly label: string;
}

/** What the native preview reports when the Pencil is squeezed; images are file:// PNGs. */
export interface PencilNote {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly shots: ReadonlyArray<{
    readonly uri: string;
    readonly width: number;
    readonly height: number;
    readonly scrollY: number;
    readonly target: PencilTarget | null;
  }>;
  readonly references: ReadonlyArray<{
    readonly refId: string;
    readonly uri: string;
    readonly sourceUrl: string;
    readonly styles: ReadonlyArray<Readonly<Record<string, string>>>;
    readonly target: PencilTarget | null;
  }>;
}

/** The note's images in the order the message numbers them: page screenshots, then references. */
export function pencilNoteImageUris(note: PencilNote): ReadonlyArray<string> {
  return [...note.shots.map((shot) => shot.uri), ...note.references.map((ref) => ref.uri)];
}

const where = (target: PencilTarget) => `\`${target.selector}\` (${target.label})`;

// Agent-facing text stays English. The first line is what the `ipad` skill keys on.
export function pencilNoteMessage(note: PencilNote): string {
  const lines = [
    `Pencil annotation from the iPad for ${note.url} (viewport ${note.viewport.width}x${note.viewport.height}).`,
    "",
  ];
  const [onlyShot] = note.shots;
  if (note.shots.length === 1 && onlyShot) {
    lines.push(
      "Screenshot 1 is attached. The red ink is my markup: circles, arrows, strike-throughs and handwritten instructions.",
    );
    if (onlyShot.target) {
      lines.push(
        `The ink sits on ${where(onlyShot.target)}. That's a hint for where to look, not a limit.`,
      );
    }
  } else {
    lines.push(
      `I marked ${note.shots.length} places on the page, so ${note.shots.length} screenshots are attached, top to bottom. The red ink is my markup: circles, arrows, strike-throughs and handwritten instructions. Read all of them; they're one request.`,
    );
    note.shots.forEach((shot, index) => {
      const on = shot.target ? `; the ink sits on ${where(shot.target)}` : "";
      lines.push(`- Screenshot ${index + 1}: page scrolled to y=${Math.round(shot.scrollY)}${on}`);
    });
    lines.push("The element hints are where to look, not a limit.");
  }
  if (note.references.length > 0) {
    lines.push(
      "",
      "Reference screenshots from other sites are attached after the page screenshots. In the page screenshot each one floats over the page as a purple-framed sticker labelled REF n; my ink and arrows show where it applies.",
    );
    note.references.forEach((ref, index) => {
      const applies = ref.target ? `, an arrow from it points at ${where(ref.target)}` : "";
      lines.push(
        `- REF ${index + 1}: from ${ref.sourceUrl}${applies}. Computed styles of the snipped elements: ${JSON.stringify(ref.styles)}`,
      );
    });
    lines.push(
      "Restyle each target to match its reference's visual style: layout, spacing, typography, shapes, shadows. Keep our content and wording unless the ink says otherwise.",
    );
  }
  lines.push(
    "",
    "Find the code that renders what I marked and make the change. The dev server hot-reloads, so don't restart it. The iPad shows your latest chat message as live progress next to my note, so keep messages short while you work.",
    "",
    "There is no reply file for this note. Start your final message with one short sentence summarizing the change. The iPad shows it.",
  );
  return lines.join("\n");
}
