import { MOBILE_DEFAULT_STORED_LAYOUT } from "@t3tools/client-runtime/thread-row-layout";
import { DEFAULT_STORED_SIDEBAR_ROW_LAYOUT } from "@t3tools/shared/sidebarRowLayout";

import { useAdaptiveWorkspaceLayout } from "../../features/layout/adaptive-workspace-context";
import { isCompactThreadSidebar } from "./sidebarDensity";

export function useThreadRowLayoutDefaults() {
  const { layout } = useAdaptiveWorkspaceLayout();
  return isCompactThreadSidebar(layout.usesSplitView)
    ? DEFAULT_STORED_SIDEBAR_ROW_LAYOUT
    : MOBILE_DEFAULT_STORED_LAYOUT;
}
