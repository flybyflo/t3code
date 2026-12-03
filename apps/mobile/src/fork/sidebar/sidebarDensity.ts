import type { ViewStyle } from "react-native";

import { MOBILE_TEXT_CLASSES } from "../../lib/typography";
import { NATIVE_WORKSPACE_COLUMNS_SUPPORTED } from "../../native/NativeWorkspaceColumns";

export function isCompactThreadSidebar(inSidebar: boolean) {
  return inSidebar && NATIVE_WORKSPACE_COLUMNS_SUPPORTED;
}

export const SIDEBAR_ROW_TITLE = {
  role: "footnote",
  className: MOBILE_TEXT_CLASSES.footnote,
} as const;

const SIDEBAR_ROW_PADDING = 4;

export const SIDEBAR_ROW_STYLE = {
  borderRadius: 8,
  paddingHorizontal: SIDEBAR_ROW_PADDING,
  paddingVertical: SIDEBAR_ROW_PADDING,
} satisfies ViewStyle;
