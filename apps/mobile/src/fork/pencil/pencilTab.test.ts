import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { describe, expect, it } from "vite-plus/test";

import { matchingPencilTab, pencilPagePath } from "./pencilTab";

function tab(tabId: string, url: string | null): PreviewSessionSnapshot {
  return {
    threadId: "thread-1",
    tabId,
    navStatus: url === null ? { _tag: "Idle" } : { _tag: "Success", url, title: "" },
    canGoBack: false,
    canGoForward: false,
    runtime: "server",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("pencilPagePath", () => {
  it("keeps the origin and path and drops the query and hash", () => {
    expect(pencilPagePath("http://localhost:5173/pricing?plan=pro#faq")).toBe(
      "http://localhost:5173/pricing",
    );
    expect(pencilPagePath("https://example.com")).toBe("https://example.com/");
  });

  it("returns an empty string unless the URL is http or https", () => {
    expect(pencilPagePath("about:blank")).toBe("");
    expect(pencilPagePath("file:///Users/me/index.html")).toBe("");
    expect(pencilPagePath("not a url")).toBe("");
    expect(pencilPagePath("")).toBe("");
  });
});

describe("matchingPencilTab", () => {
  const tabs = [
    tab("idle", null),
    tab("other-port", "http://localhost:3000/pricing?plan=pro"),
    tab("other-query", "http://localhost:5173/pricing?plan=free"),
    tab("other-path", "http://localhost:5173/?plan=pro"),
    tab("same", "http://localhost:5173/pricing?plan=pro#faq"),
  ];

  it("matches a tab on the same URL", () => {
    expect(matchingPencilTab(tabs, "http://localhost:5173/pricing?plan=pro")?.tabId).toBe("same");
    expect(
      matchingPencilTab([tab("root", "http://localhost:5173/")], "http://localhost:5173")?.tabId,
    ).toBe("root");
  });

  it("does not match a tab on another port", () => {
    expect(matchingPencilTab(tabs, "http://localhost:4000/pricing?plan=pro")).toBeNull();
  });

  it("does not match a tab with another query", () => {
    expect(matchingPencilTab(tabs, "http://localhost:5173/pricing?plan=team")).toBeNull();
    expect(matchingPencilTab(tabs, "http://localhost:5173/pricing")).toBeNull();
  });

  it("matches nothing for a URL that is not http or https", () => {
    expect(matchingPencilTab([tab("blank", "about:blank")], "about:blank")).toBeNull();
  });
});
