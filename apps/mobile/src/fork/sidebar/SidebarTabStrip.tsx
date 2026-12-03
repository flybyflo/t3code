import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { useAdaptiveWorkspaceLayout } from "../../features/layout/adaptive-workspace-context";
import {
  NAVIGATION_TAB_ICONS,
  WORKSPACE_TAB_LABELS,
} from "../../features/layout/workspace/navigation-tabs";
import type { WorkspaceTab } from "../../features/layout/workspace/workspace-tabs-state";
import { cn } from "../../lib/cn";
import { isCompactThreadSidebar } from "./sidebarDensity";

type StripTab = WorkspaceTab | "settings";

const STRIP_ROW_HEIGHT = 44;
const STRIP_MIN_BOTTOM_PADDING = 6;

export function useSidebarTabStrip() {
  const { layout } = useAdaptiveWorkspaceLayout();
  return isCompactThreadSidebar(layout.usesSplitView);
}

export function sidebarTabStripBottomClearance(input: {
  readonly bottomInset: number;
  readonly keyboardHeight: number;
}) {
  return (
    STRIP_ROW_HEIGHT +
    Math.max(input.bottomInset, input.keyboardHeight, STRIP_MIN_BOTTOM_PADDING) +
    12
  );
}

export function SidebarTabStrip(props: {
  readonly tabs: ReadonlyArray<StripTab>;
  readonly selectedTab: StripTab;
  readonly onSelect: (tab: StripTab) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      className="absolute inset-x-0 bottom-0 flex-row items-end gap-0.5 border-t border-border-subtle bg-drawer px-2"
      style={{
        height: STRIP_ROW_HEIGHT + Math.max(insets.bottom, STRIP_MIN_BOTTOM_PADDING),
        paddingBottom: Math.max(insets.bottom, STRIP_MIN_BOTTOM_PADDING),
      }}
    >
      {props.tabs.map((tab) => {
        const selected = tab === props.selectedTab;
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityLabel={tab === "settings" ? gt("Settings") : m(WORKSPACE_TAB_LABELS[tab])}
            accessibilityState={{ selected }}
            hitSlop={2}
            className={cn(
              "size-10 items-center justify-center rounded-lg active:opacity-60",
              selected && "bg-thread-hover",
            )}
            onPress={() => props.onSelect(tab)}
          >
            <SymbolView
              name={tab === "settings" ? "gearshape" : NAVIGATION_TAB_ICONS[tab]}
              size={18}
              tintColorClassName={
                selected ? "accent-primary-text" : "accent-drawer-foreground-muted"
              }
            />
          </Pressable>
        );
      })}
    </View>
  );
}
