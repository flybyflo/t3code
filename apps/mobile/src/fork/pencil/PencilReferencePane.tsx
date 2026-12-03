import { normalizePreviewUrl } from "@t3tools/shared/preview";
import { msg, useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View, type DimensionValue } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { RoundButton } from "../../features/browser/BrowserBar";
import { WorkspacePaneDivider } from "../../features/layout/workspace-pane-divider";
import { m } from "../../i18n/messages";
import { isDarkThemeColor } from "../../lib/mobileTheme";
import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import {
  DockedPreviewViewport,
  DockedViewportMenu,
  type DockedViewportMode,
} from "./DockedPreviewViewport";
import {
  PencilReferenceView,
  type PencilReferenceNavigation,
  type PencilReferenceViewRef,
} from "./PencilReferenceView";

const DEFAULT_REFERENCE_FRACTION = 0.36;
const MIN_REFERENCE_WIDTH = 180;
const MIN_PREVIEW_WIDTH = 240;

export function PencilPreviewSplit(props: {
  readonly enabled: boolean;
  readonly topInset: number;
  readonly referenceOpen: boolean;
  readonly viewportMode: DockedViewportMode | undefined;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const [width, setWidth] = useState(0);
  const [referenceFraction, setReferenceFraction] = useState(DEFAULT_REFERENCE_FRACTION);
  const resizeStartWidth = useRef(0);
  if (!props.enabled) return props.children;

  const minReferenceWidth = Math.min(MIN_REFERENCE_WIDTH, width / 3);
  const minPreviewWidth = Math.min(MIN_PREVIEW_WIDTH, width / 2);
  const constrainReferenceWidth = (preferredWidth: number) =>
    Math.min(width - minPreviewWidth, Math.max(minReferenceWidth, preferredWidth));
  const referenceWidth = constrainReferenceWidth(width * referenceFraction);

  return (
    <GestureHandlerRootView
      style={{ flex: 1, flexDirection: "row" }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {props.viewportMode === undefined ? (
        props.children
      ) : (
        <DockedPreviewViewport mode={props.viewportMode}>{props.children}</DockedPreviewViewport>
      )}
      {props.referenceOpen ? (
        <>
          <WorkspacePaneDivider
            accessibilityLabel={gt("Resize detail pane")}
            currentWidth={referenceWidth}
            resizeDirection={-1}
            showGrip
            style={{ alignSelf: "center", marginTop: props.topInset }}
            onResizeStart={() => {
              resizeStartWidth.current = referenceWidth;
            }}
            onResizeBy={(delta) => {
              if (width === 0) return;
              const next = constrainReferenceWidth(resizeStartWidth.current + delta);
              setReferenceFraction(next / width);
            }}
          />
          <PencilReferencePane
            topInset={props.topInset}
            width={width > 0 ? referenceWidth : `${DEFAULT_REFERENCE_FRACTION * 100}%`}
          />
        </>
      ) : null}
    </GestureHandlerRootView>
  );
}

function PencilReferencePane(props: { readonly topInset: number; readonly width: DimensionValue }) {
  const gt = useGT();
  const { themeVariables } = useAppearancePreferences();
  const view = useRef<PencilReferenceViewRef>(null);
  const [initialUrl, setInitialUrl] = useState<string | null>(null);
  const [page, setPage] = useState<PencilReferenceNavigation | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = page?.url || initialUrl || "";

  const open = (value: string) => {
    const next = normalizedOrNull(value);
    if (next === null) {
      Dialog.alert(m(msg("Could not open this address")), m(msg("Enter an http or https URL.")));
      return;
    }
    if (initialUrl === null) setInitialUrl(next);
    else void view.current?.loadUrl(next);
  };

  return (
    <View
      className="shrink-0 border-l border-border-subtle bg-screen"
      style={{ marginTop: props.topInset, width: props.width }}
    >
      <View className="flex-row items-center gap-1 px-2 py-2">
        {page?.canGoBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt("Back", { $context: "browser history" })}
            onPress={() => void view.current?.goBack()}
            className="size-9 items-center justify-center"
          >
            <SymbolView
              name="chevron.left"
              size={16}
              tintColor={themeVariables["--color-foreground"]}
            />
          </Pressable>
        ) : null}
        <TextInput
          accessibilityLabel={gt("Reference address")}
          value={draft ?? shown}
          onFocus={() => setDraft(shown)}
          onChangeText={setDraft}
          onBlur={() => setDraft(null)}
          onSubmitEditing={() => {
            const value = draft ?? shown;
            setDraft(null);
            open(value);
          }}
          placeholder={gt("Open a site to borrow from")}
          placeholderTextColor={themeVariables["--color-foreground-muted"]}
          selectionColor={themeVariables["--color-primary"]}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          selectTextOnFocus
          numberOfLines={1}
          className="h-9 min-w-0 flex-1 rounded-full bg-card px-3 font-sans text-[15px] text-foreground"
        />
      </View>
      {initialUrl === null ? (
        <View className="flex-1 justify-center">
          <EmptyState
            variant="plain"
            title={gt("Snip a reference")}
            detail={gt(
              "Open another site, circle part of it with the Pencil, then drag the snip onto your page.",
            )}
          />
        </View>
      ) : (
        <PencilReferenceView
          ref={view}
          style={{ flex: 1 }}
          url={initialUrl}
          onNavigationChange={({ nativeEvent }) => setPage(nativeEvent)}
        />
      )}
    </View>
  );
}

export function PencilPreviewControls(props: {
  readonly enabled: boolean;
  readonly immersive: boolean;
  readonly viewportMode: DockedViewportMode | undefined;
  readonly onViewportChange: (mode: DockedViewportMode) => void;
  readonly referenceOpen: boolean;
  readonly onToggleReference: () => void;
  readonly pageColor: string | null;
}) {
  if (!props.enabled) return null;
  return (
    <>
      {props.viewportMode === undefined ? null : (
        <DockedViewportMenu mode={props.viewportMode} onChange={props.onViewportChange} />
      )}
      <PencilReferenceToggle
        open={props.referenceOpen}
        flat={props.immersive}
        pageColor={props.pageColor}
        onPress={props.onToggleReference}
      />
    </>
  );
}

function PencilReferenceToggle(props: {
  readonly open: boolean;
  readonly flat: boolean;
  readonly pageColor: string | null;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { themeVariables } = useAppearancePreferences();
  const sheetColor = themeVariables["--color-sheet-solid"];
  const surface = props.flat ? sheetColor : props.pageColor || sheetColor;
  return (
    <RoundButton
      icon="sidebar.right"
      label={props.open ? gt("Hide reference site") : gt("Show reference site")}
      ink={isDarkThemeColor(surface) ? "light" : "dark"}
      flat={props.flat}
      onPress={props.onPress}
    />
  );
}

function normalizedOrNull(value: string): string | null {
  try {
    return normalizePreviewUrl(value);
  } catch {
    return null;
  }
}
