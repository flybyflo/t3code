import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";

function httpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** The page ink belongs to: the URL's origin and path, or "" unless it is http or https. */
export function pencilPagePath(url: string): string {
  const parsed = httpUrl(url);
  return parsed === null ? "" : `${parsed.origin}${parsed.pathname}`;
}

/** The tab that already shows `url`, compared by origin, path and query. */
export function matchingPencilTab(tabs: ReadonlyArray<PreviewSessionSnapshot>, url: string) {
  const wanted = httpUrl(url);
  if (wanted === null) return null;
  return (
    tabs.find((tab) => {
      const shown = tab.navStatus._tag === "Idle" ? null : httpUrl(tab.navStatus.url);
      return (
        shown !== null &&
        shown.origin === wanted.origin &&
        shown.pathname === wanted.pathname &&
        shown.search === wanted.search
      );
    }) ?? null
  );
}
