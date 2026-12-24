import { useAtom } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { createContext, use, useState, type ReactNode } from "react";
import { View } from "react-native";
import { ScopedVariables } from "uniwind";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../../features/layout/adaptive-workspace-context";
import {
  AppearancePreferencesOverride,
  useAppearancePreferences,
} from "../../features/settings/appearance/AppearancePreferencesProvider";
import type { ThreadDetailScreenProps } from "../../features/threads/ThreadDetailScreen";
import { resolveAppearance, resolveTextScaleVariables } from "../../lib/appearancePreferences";
import { NATIVE_WORKSPACE_COLUMNS_SUPPORTED } from "../../native/NativeWorkspaceColumns";
import { ThreadDetailsPanel } from "./ThreadDetailsPanel";
import {
  resolveThreadPanelPlacement,
  tabletChatBaseFontSize,
  type ThreadPanelPlacement,
} from "./threadPanelModel";

const threadPanelHiddenAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-fork-thread-panel-hidden"),
);

interface ThreadPanelState {
  readonly placement: ThreadPanelPlacement;
  readonly regularWidthTablet: boolean;
  readonly toggle: () => void;
  readonly setColumnWidth: (width: number) => void;
}

const ThreadPanelContext = createContext<ThreadPanelState | null>(null);

// Each thread mounts a new screen host; starting from the last width keeps the panel from popping in.
let lastColumnWidth: number | null = null;

/** Wraps a thread screen's header and body, so the header can toggle the body's details panel. */
export function ThreadPanelScope(props: {
  readonly togglable: boolean;
  readonly children: ReactNode;
}) {
  if (!NATIVE_WORKSPACE_COLUMNS_SUPPORTED) return props.children;
  return <TabletThreadPanelScope {...props} />;
}

function TabletThreadPanelScope(props: {
  readonly togglable: boolean;
  readonly children: ReactNode;
}) {
  const { layout } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const [hidden, setHidden] = useAtom(threadPanelHiddenAtom);
  const [columnWidth, setColumnWidth] = useState(() => (props.togglable ? lastColumnWidth : null));
  const regularWidthTablet = layout.variant !== "compact";
  const state: ThreadPanelState = {
    placement: resolveThreadPanelPlacement({
      regularWidthTablet,
      togglable: props.togglable,
      inspectorOpen: panes.auxiliaryPaneVisible,
      columnWidth,
      hidden,
    }),
    regularWidthTablet,
    toggle: () => setHidden(!hidden),
    setColumnWidth: (width) => {
      if (props.togglable) lastColumnWidth = width;
      setColumnWidth((current) =>
        current !== null && Math.abs(current - width) <= 1 ? current : width,
      );
    },
  };
  return <ThreadPanelContext value={state}>{props.children}</ThreadPanelContext>;
}

export function useThreadPanelToggleAction(): AppBarAction | null {
  const gt = useGT();
  const state = use(ThreadPanelContext);
  if (state === null || state.placement === "unavailable") return null;
  const shown = state.placement === "shown";
  return {
    accessibilityLabel: shown ? gt`Hide thread details` : gt`Show thread details`,
    icon: "sidebar.right",
    selected: shown,
    onPress: state.toggle,
  };
}

/** The conversation at desktop text density, with the details panel beside it when it fits. */
export function ThreadPanelLayout(props: {
  readonly screenProps: ThreadDetailScreenProps;
  readonly children: ReactNode;
}) {
  const state = use(ThreadPanelContext);
  if (state === null) return props.children;
  return (
    <TabletChatText enabled={state.regularWidthTablet}>
      <View
        style={{ flex: 1, flexDirection: "row" }}
        onLayout={(event) => state.setColumnWidth(Math.round(event.nativeEvent.layout.width))}
      >
        <View style={{ flex: 1 }}>{props.children}</View>
        {state.placement === "shown" ? (
          <TabletChatText enabled>
            <ThreadDetailsPanel
              environmentId={props.screenProps.environmentId}
              thread={props.screenProps.selectedThread}
              threadCwd={props.screenProps.threadCwd}
              environmentLabel={props.screenProps.environmentLabel}
              serverConfig={props.screenProps.serverConfig}
            />
          </TabletChatText>
        ) : null}
      </View>
    </TabletChatText>
  );
}

const NO_VARIABLES = {};

function TabletChatText(props: { readonly enabled: boolean; readonly children: ReactNode }) {
  const parent = useAppearancePreferences();
  const { appearance } = parent;
  const baseFontSize = props.enabled
    ? tabletChatBaseFontSize(appearance.baseFontSize)
    : appearance.baseFontSize;
  const value =
    baseFontSize === appearance.baseFontSize
      ? parent
      : {
          ...parent,
          appearance: resolveAppearance({
            baseFontSize,
            codeFontSize: appearance.isCodeFontSizeCustom ? appearance.codeFontSize : null,
            terminalFontSize: appearance.isTerminalFontSizeCustom
              ? appearance.terminalFontSize
              : null,
            codeWordBreak: appearance.codeWordBreak,
          }),
        };
  const variables =
    baseFontSize === appearance.baseFontSize
      ? NO_VARIABLES
      : resolveTextScaleVariables(baseFontSize);
  return (
    <AppearancePreferencesOverride value={value}>
      <ScopedVariables variables={variables}>{props.children}</ScopedVariables>
    </AppearancePreferencesOverride>
  );
}
