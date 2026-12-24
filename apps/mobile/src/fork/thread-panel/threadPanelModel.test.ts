import type { VcsStatusResult } from "@t3tools/contracts/git";
import { describe, expect, it } from "vite-plus/test";

import {
  resolveThreadPanelChanges,
  resolveThreadPanelPlacement,
  tabletChatBaseFontSize,
} from "./threadPanelModel";

const ipad = {
  regularWidthTablet: true,
  togglable: true,
  inspectorOpen: false,
  columnWidth: 874,
  hidden: false,
};

describe("resolveThreadPanelPlacement", () => {
  it("shows beside a wide iPad conversation and hides when the user hides it", () => {
    expect(resolveThreadPanelPlacement(ipad)).toBe("shown");
    expect(resolveThreadPanelPlacement({ ...ipad, hidden: true })).toBe("hidden");
  });

  it("is unavailable on phones, narrow columns, with the inspector open, or without a toggle", () => {
    expect(resolveThreadPanelPlacement({ ...ipad, regularWidthTablet: false })).toBe("unavailable");
    expect(resolveThreadPanelPlacement({ ...ipad, columnWidth: 694 })).toBe("unavailable");
    expect(resolveThreadPanelPlacement({ ...ipad, columnWidth: null })).toBe("unavailable");
    expect(resolveThreadPanelPlacement({ ...ipad, inspectorOpen: true })).toBe("unavailable");
    expect(resolveThreadPanelPlacement({ ...ipad, togglable: false })).toBe("unavailable");
  });

  it("fits at exactly the panel plus the minimum conversation width", () => {
    expect(resolveThreadPanelPlacement({ ...ipad, columnWidth: 780 })).toBe("shown");
    expect(resolveThreadPanelPlacement({ ...ipad, columnWidth: 779 })).toBe("unavailable");
  });
});

describe("tabletChatBaseFontSize", () => {
  it("steps the chosen size down to desktop density without going below the minimum", () => {
    expect(tabletChatBaseFontSize(16)).toBe(14);
    expect(tabletChatBaseFontSize(20)).toBe(18);
    expect(tabletChatBaseFontSize(12)).toBe(11);
  });
});

function status(overrides: Record<string, unknown>): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feature/panel",
    hasWorkingTreeChanges: false,
    workingTree: { files: [], insertions: 0, deletions: 0 },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    pr: null,
    ...overrides,
  } as VcsStatusResult;
}

describe("resolveThreadPanelChanges", () => {
  it("prefers the branch diff against its base", () => {
    expect(
      resolveThreadPanelChanges(
        status({
          hasWorkingTreeChanges: true,
          workingTree: { files: [], insertions: 3, deletions: 1 },
          branchChanges: { baseRef: "origin/main", insertions: 42, deletions: 7 },
        }),
      ),
    ).toEqual({ kind: "branch", baseRef: "origin/main", insertions: 42, deletions: 7 });
  });

  it("falls back to uncommitted edits, and to nothing for a clean tree or a plain folder", () => {
    expect(
      resolveThreadPanelChanges(
        status({
          hasWorkingTreeChanges: true,
          workingTree: { files: [], insertions: 5, deletions: 2 },
        }),
      ),
    ).toEqual({ kind: "working-tree", insertions: 5, deletions: 2 });
    expect(resolveThreadPanelChanges(status({}))).toBeNull();
    expect(resolveThreadPanelChanges(status({ isRepo: false }))).toBeNull();
    expect(resolveThreadPanelChanges(null)).toBeNull();
  });
});
