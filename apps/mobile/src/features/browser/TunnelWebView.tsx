import type { EnvironmentId } from "@t3tools/contracts";
import { requireNativeModule, requireNativeView } from "expo";
import { useRef, type Ref } from "react";
import {
  Platform,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type ViewProps,
} from "react-native";

import type { PencilJobView } from "../../fork/pencil/pencilJobs";
import type { PencilNote } from "../../fork/pencil/pencilNote";
import { readPreviewTunnelUrl } from "../../state/previewTunnel";

export interface TunnelNavigation {
  readonly url: string;
  readonly title: string;
  readonly loading: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  /** iOS only: the page's theme-color, else its background, as #rrggbb; empty when unknown. */
  readonly pageColor?: string;
}

const TUNNEL_FAILURE_CAUSES = ["environment", "port", "outdated"] as const;
type TunnelFailureCause = (typeof TUNNEL_FAILURE_CAUSES)[number];

export interface TunnelWebViewRef {
  readonly loadUrl: (url: string) => Promise<void>;
  readonly goBack: () => Promise<void>;
  readonly goForward: () => Promise<void>;
  readonly reload: () => Promise<void>;
  /** iOS with `pencilEnabled` only. */
  readonly setPencilJobs: (jobs: ReadonlyArray<PencilJobView>) => Promise<void>;
}

const PreviewTunnel = requireNativeModule<{
  resolveAccess(requestId: string, url: string | null): void;
}>("T3PreviewTunnel");

const NativeTunnelWebView = requireNativeView<
  ViewProps & {
    readonly ref?: Ref<TunnelWebViewRef>;
    readonly environmentId: string;
    readonly url: string;
    readonly topInset?: number;
    readonly onAccessRequest: (event: NativeSyntheticEvent<{ requestId: string }>) => void;
    readonly onNavigationChange: (event: NativeSyntheticEvent<TunnelNavigation>) => void;
    readonly onLoadError: (
      event: NativeSyntheticEvent<{
        code: number;
        description: string;
        url: string;
        debug?: string;
        cause?: string;
      }>,
    ) => void;
    readonly onPageScroll: (event: NativeSyntheticEvent<{ y: number }>) => void;
    readonly pencilEnabled?: boolean;
    readonly pencilScope?: string;
    readonly onPencilNote?: (event: NativeSyntheticEvent<PencilNote>) => void;
  }
>("T3PreviewTunnel");

/** A native webview whose localhost is the environment's loopback, reached through its tunnel. */
export function TunnelWebView({
  environmentId,
  url,
  ref,
  onNavigationChange,
  onLoadError,
  onScrollDirection,
  onAccess,
  topInset,
  pencilEnabled,
  pencilScope,
  onPencilNote,
  ...props
}: ViewProps & {
  readonly environmentId: EnvironmentId;
  readonly url: string;
  readonly ref?: Ref<TunnelWebViewRef>;
  readonly onNavigationChange: (navigation: TunnelNavigation) => void;
  /**
   * `url` is the address that failed, or empty when the platform does not report it.
   * `unsupported` means this device's webview cannot route localhost at all.
   */
  readonly onLoadError: (failure: {
    readonly url: string;
    readonly unsupported: boolean;
    readonly description: string;
    /** What the native proxy saw, shown with the error so a report carries it. iOS only. */
    readonly debug?: string;
    /**
     * Whether the environment itself was out of reach (`environment`), answered that nothing
     * listens on the port (`port`), or runs a T3 Code server without the tunnel (`outdated`).
     */
    readonly cause?: TunnelFailureCause;
  }) => void;
  /** Whether the last connection could get into the environment's tunnel at all. */
  readonly onAccess?: (available: boolean) => void;
  /** iOS only: room at the top the page scrolls under, for a bar laid over it. */
  readonly topInset?: number;
  /** Reported every few dozen points the page scrolls; "up" also at the top. */
  readonly onScrollDirection?: (direction: "up" | "down") => void;
  /** iOS only: the page takes Pencil ink and reports each squeezed note. */
  readonly pencilEnabled?: boolean;
  /** iOS only: keeps the page's stored notes apart per thread. */
  readonly pencilScope?: string;
  readonly onPencilNote?: (note: PencilNote) => void;
}) {
  const scrollY = useRef(0);
  // Styling goes on a plain View: a native view from `requireNativeView` ignores className.
  return (
    <View {...props}>
      <NativeTunnelWebView
        style={StyleSheet.absoluteFill}
        ref={ref}
        environmentId={environmentId}
        url={url}
        {...(Platform.OS === "ios" ? { topInset: topInset ?? 0 } : {})}
        {...(Platform.OS === "ios"
          ? {
              // Always set, so turning it off reaches the view instead of leaving the old value.
              pencilEnabled: pencilEnabled ?? false,
              pencilScope: pencilScope ?? "",
              onPencilNote: ({ nativeEvent }) => onPencilNote?.(nativeEvent),
            }
          : {})}
        onAccessRequest={({ nativeEvent }) => {
          void readPreviewTunnelUrl(environmentId).then((tunnelUrl) => {
            onAccess?.(tunnelUrl !== null);
            PreviewTunnel.resolveAccess(nativeEvent.requestId, tunnelUrl);
          });
        }}
        onNavigationChange={({ nativeEvent }) => onNavigationChange(nativeEvent)}
        onPageScroll={({ nativeEvent }) => {
          const down = nativeEvent.y > 0 && nativeEvent.y > scrollY.current;
          scrollY.current = nativeEvent.y;
          onScrollDirection?.(down ? "down" : "up");
        }}
        onLoadError={({ nativeEvent }) =>
          onLoadError({
            url: nativeEvent.url,
            // The view reports a setup failure with no URL and code -1, before any page loads.
            unsupported: nativeEvent.code === -1 && nativeEvent.url === "",
            description: nativeEvent.description,
            debug: nativeEvent.debug,
            cause: TUNNEL_FAILURE_CAUSES.find((cause) => cause === nativeEvent.cause),
          })
        }
      />
    </View>
  );
}
