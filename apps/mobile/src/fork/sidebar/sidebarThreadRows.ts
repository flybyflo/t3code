import {
  DEFAULT_STORED_LAYOUT,
  MOBILE_DEFAULT_STORED_LAYOUT,
} from "@t3tools/client-runtime/thread-row-layout";

import { useAdaptiveWorkspaceLayout } from "../../features/layout/adaptive-workspace-context";
import { isCompactThreadSidebar } from "./sidebarDensity";

export function useThreadRowLayoutDefaults() {
  const { layout } = useAdaptiveWorkspaceLayout();
  return isCompactThreadSidebar(layout.usesSplitView)
    ? DEFAULT_STORED_LAYOUT
    : MOBILE_DEFAULT_STORED_LAYOUT;
}
