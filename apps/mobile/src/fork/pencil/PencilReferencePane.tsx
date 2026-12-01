import { normalizePreviewUrl } from "@t3tools/shared/preview";
import { msg, useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { RoundButton } from "../../features/browser/BrowserBar";
import { m } from "../../i18n/messages";
import { isDarkThemeColor } from "../../lib/mobileTheme";
import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";
import {
  PencilReferenceView,
  type PencilReferenceNavigation,
  type PencilReferenceViewRef,
} from "./PencilReferenceView";

/** The page gives up this much of its width while the reference pane is open. */
export const PENCIL_REFERENCE_PANE_WIDTH = "36%";

/** Another site beside the preview, for snipping references with the Pencil. */
export function PencilReferencePane(props: { readonly topInset: number }) {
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
      className="absolute right-0 bottom-0 border-l border-border-subtle bg-screen"
      style={{ top: props.topInset, width: PENCIL_REFERENCE_PANE_WIDTH }}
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

/** The browser bar's button that shows or hides the reference pane, inked like its neighbors. */
export function PencilReferenceToggle(props: {
  readonly open: boolean;
  readonly pageColor: string | null;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { themeVariables } = useAppearancePreferences();
  const surface = props.pageColor || themeVariables["--color-sheet-solid"];
  return (
    <RoundButton
      icon="sidebar.right"
      label={props.open ? gt("Hide reference site") : gt("Show reference site")}
      ink={isDarkThemeColor(surface) ? "light" : "dark"}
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
