import { requireNativeView } from "expo";
import type { Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

import type { PencilNote } from "./pencilNote";

export interface PencilStreamViewRef {
  readonly finishNote: (id: string, sent: boolean) => Promise<void>;
}

export const PencilStreamView = requireNativeView<
  ViewProps & {
    readonly ref?: Ref<PencilStreamViewRef>;
    readonly enabled: boolean;
    readonly pageKey: string;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly onPencilNote: (event: NativeSyntheticEvent<PencilNote>) => void;
  }
>("T3Fork", "T3PencilStreamView");
