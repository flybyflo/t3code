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

export const SIDEBAR_ROW_STYLE = {
  borderRadius: 8,
  paddingHorizontal: 6,
  paddingVertical: 4,
} satisfies ViewStyle;

export const GROUP_CARD_RADIUS = 10;

/** Grouped rows stack without gaps or rounded corners, so the group's tint reads as one card. */
export function sidebarGroupRowStyle(end: boolean) {
  return {
    borderRadius: 0,
    borderBottomLeftRadius: end ? GROUP_CARD_RADIUS : 0,
    borderBottomRightRadius: end ? GROUP_CARD_RADIUS : 0,
    paddingLeft: SIDEBAR_ROW_STYLE.paddingHorizontal,
    paddingRight: 12,
    paddingVertical: 7,
  } satisfies ViewStyle;
}

export function sidebarGroupRowContainerStyle(end: boolean) {
  return { borderRadius: 0, marginBottom: end ? SIDEBAR_GROUP_GAP : 0 } satisfies ViewStyle;
}

export const SIDEBAR_GROUP_GAP = 6;

/** Inset so the group's card stays visible around the selection. Draw it under the tint, which keeps its contrast with the card. */
export const SIDEBAR_GROUP_SELECTION_STYLE = {
  position: "absolute",
  top: 3,
  bottom: 3,
  left: 4,
  right: 4,
  borderRadius: SIDEBAR_ROW_STYLE.borderRadius,
} satisfies ViewStyle;
