import { requireNativeView } from "expo";
import type { Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

export interface PencilReferenceNavigation {
  readonly url: string;
  readonly title: string;
  readonly loading: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
}

export interface PencilReferenceViewRef {
  readonly loadUrl: (url: string) => Promise<void>;
  readonly goBack: () => Promise<void>;
}

export const PencilReferenceView = requireNativeView<
  ViewProps & {
    readonly ref?: Ref<PencilReferenceViewRef>;
    readonly url: string;
    readonly onNavigationChange?: (event: NativeSyntheticEvent<PencilReferenceNavigation>) => void;
  }
>("T3PreviewTunnel", "T3PencilReferenceView");
