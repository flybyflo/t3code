import type { VcsStatusResult } from "@t3tools/contracts/git";

import { MIN_BASE_FONT_SIZE } from "../../lib/appearancePreferences";

export const THREAD_PANEL_WIDTH = 260;
// Below this the conversation column would be narrower than a phone in landscape.
const THREAD_PANEL_MIN_CHAT_WIDTH = 520;
// Desktop's chat body is 14px against the phone's 16pt.
const TABLET_CHAT_FONT_SIZE_STEP = 2;

export type ThreadPanelPlacement = "unavailable" | "hidden" | "shown";

export function resolveThreadPanelPlacement(input: {
  readonly regularWidthTablet: boolean;
  readonly togglable: boolean;
  readonly inspectorOpen: boolean;
  readonly columnWidth: number | null;
  readonly hidden: boolean;
}): ThreadPanelPlacement {
  if (
    !input.regularWidthTablet ||
    !input.togglable ||
    input.inspectorOpen ||
    input.columnWidth === null ||
    input.columnWidth < THREAD_PANEL_WIDTH + THREAD_PANEL_MIN_CHAT_WIDTH
  ) {
    return "unavailable";
  }
  return input.hidden ? "hidden" : "shown";
}

export function tabletChatBaseFontSize(baseFontSize: number): number {
  return Math.max(MIN_BASE_FONT_SIZE, baseFontSize - TABLET_CHAT_FONT_SIZE_STEP);
}

export type ThreadPanelChanges =
  | {
      readonly kind: "branch";
      readonly baseRef: string;
      readonly insertions: number;
      readonly deletions: number;
    }
  | { readonly kind: "working-tree"; readonly insertions: number; readonly deletions: number };

/** Branch changes against their base when the server reports one, else uncommitted edits. */
export function resolveThreadPanelChanges(
  status: VcsStatusResult | null,
): ThreadPanelChanges | null {
  if (status === null || !status.isRepo) return null;
  const branch = status.branchChanges;
  if (branch && branch.baseRef !== null) {
    return {
      kind: "branch",
      baseRef: branch.baseRef,
      insertions: branch.insertions,
      deletions: branch.deletions,
    };
  }
  if (!status.hasWorkingTreeChanges) return null;
  return {
    kind: "working-tree",
    insertions: status.workingTree.insertions,
    deletions: status.workingTree.deletions,
  };
}
