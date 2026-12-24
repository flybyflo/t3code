import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useRef } from "react";
import { Platform } from "react-native";

import { useDeviceType } from "../../native/native-layout-metrics";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig } from "../../state/entities";
import { previewEnvironment, serverBrowserTabsAtom } from "../../state/preview";
import { useAtomCommand } from "../../state/use-atom-command";
import { matchingPencilTab } from "./pencilTab";

// The browser route closes itself while the thread's tab list is empty, so it opens only once the
// new tab is listed.
const TAB_LISTED_TIMEOUT_MS = 5_000;

type OpenLocalPreview = (
  source: { readonly environmentId: string; readonly threadId: string },
  url: string,
) => void;

function waitUntilTabListed(threadKey: string, tabId: string) {
  const tabsAtom = serverBrowserTabsAtom(threadKey);
  return new Promise<boolean>((resolve) => {
    const settle = (listed: boolean) => {
      clearTimeout(timeout);
      unsubscribe();
      resolve(listed);
    };
    const unsubscribe = appAtomRegistry.subscribe(tabsAtom, ({ tabs }) => {
      if (tabs.some((tab) => tab.tabId === tabId)) settle(true);
    });
    const timeout = setTimeout(() => settle(false), TAB_LISTED_TIMEOUT_MS);
    if (appAtomRegistry.get(tabsAtom).tabs.some((tab) => tab.tabId === tabId)) settle(true);
  });
}

/**
 * Opens a pressed localhost link as a streamed server browser tab on an iPad, where the Pencil
 * draws. Everything else, and every failure, goes to `fallback`.
 */
export function useOpenPencilPreview(
  environmentId: EnvironmentId,
  fallback: OpenLocalPreview,
): OpenLocalPreview {
  const navigation = useNavigation();
  const deviceType = useDeviceType();
  const serverBrowser =
    useEnvironmentServerConfig(environmentId)?.environment.capabilities.serverBrowser === true;
  const permitted = useAtomValue(previewEnvironment.open.permissionAtom(environmentId));
  const open = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const adjust = useAtomCommand(previewEnvironment.adjust, { reportFailure: false });
  const opening = useRef(false);
  if (Platform.OS !== "ios" || deviceType !== "pad" || !serverBrowser || !permitted) {
    return fallback;
  }
  return (source, url) => {
    if (opening.current) return;
    const threadId = ThreadId.make(source.threadId);
    const threadKey = scopedThreadKey({ environmentId, threadId });
    const show = (tabId: string) =>
      navigation.navigate("ThreadBrowserPreview", { environmentId, threadId, tabId });
    const existing = matchingPencilTab(
      appAtomRegistry.get(serverBrowserTabsAtom(threadKey)).tabs,
      url,
    );
    if (existing !== null) {
      if (existing.navStatus._tag === "LoadFailed") {
        const input = { threadId, tabId: existing.tabId, hardReload: true };
        void adjust({ environmentId, input });
      }
      show(existing.tabId);
      return;
    }
    opening.current = true;
    void open({ environmentId, input: { threadId, url, runtime: "server" } })
      .then(async (result) => {
        const tabId =
          result._tag === "Success" && (await waitUntilTabListed(threadKey, result.value.tabId))
            ? result.value.tabId
            : null;
        if (!navigation.isFocused()) return;
        if (tabId === null) fallback(source, url);
        else show(tabId);
      })
      .finally(() => {
        opening.current = false;
      });
  };
}
