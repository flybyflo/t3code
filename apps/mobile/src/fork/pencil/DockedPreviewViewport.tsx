import { msg, useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

import { ControlPill } from "../../components/ui/ControlPill";
import { Menu } from "../../components/ui/Menu";
import { fitVideoFrame } from "../../lib/videoFrameFit";

export type DockedViewportMode = "fill" | "widescreen";

const FULL_HD_VIEWPORT = { width: 1920, height: 1080 };
const FILL_FRAME: ViewStyle = { flex: 1, alignSelf: "stretch" };

const MODES = ["fill", "widescreen"] as const satisfies ReadonlyArray<DockedViewportMode>;
const FIT_TO_SCREEN = msg("Fit to screen");

export function DockedPreviewViewport(props: {
  readonly mode: DockedViewportMode;
  readonly children: ReactNode;
}) {
  const [body, setBody] = useState<{ width: number; height: number } | null>(null);
  const frame =
    props.mode === "widescreen" && body
      ? fitVideoFrame(FULL_HD_VIEWPORT, body, Number.POSITIVE_INFINITY)
      : null;
  const bars =
    body && frame
      ? { vertical: (body.height - frame.height) / 2, horizontal: (body.width - frame.width) / 2 }
      : null;
  const viewportStyle: ViewStyle =
    body && frame
      ? {
          ...FULL_HD_VIEWPORT,
          position: "absolute",
          left: (body.width - FULL_HD_VIEWPORT.width) / 2,
          top: (body.height - FULL_HD_VIEWPORT.height) / 2,
          transform: [{ scale: frame.width / FULL_HD_VIEWPORT.width }],
        }
      : FILL_FRAME;

  return (
    <View
      className="min-w-0 flex-1 items-center justify-center overflow-hidden"
      onLayout={({ nativeEvent }) =>
        setBody({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })
      }
    >
      {bars ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderColor: "#000000",
              borderTopWidth: bars.vertical,
              borderBottomWidth: bars.vertical,
              borderLeftWidth: bars.horizontal,
              borderRightWidth: bars.horizontal,
            },
          ]}
        />
      ) : null}
      <View style={viewportStyle}>{props.children}</View>
    </View>
  );
}

export function DockedViewportMenu(props: {
  readonly mode: DockedViewportMode;
  readonly onChange: (mode: DockedViewportMode) => void;
}) {
  const gt = useGT();
  const resolveMessage = useMessages();
  const label = gt("Viewport");
  const titles = {
    fill: resolveMessage(FIT_TO_SCREEN),
    widescreen: `16:9 · ${FULL_HD_VIEWPORT.height}p`,
  } satisfies Record<DockedViewportMode, string>;

  return (
    <Menu
      accessible
      accessibilityLabel={label}
      accessibilityRole="button"
      title={label}
      actions={MODES.map((mode) => ({
        id: mode,
        title: titles[mode],
        state: mode === props.mode ? "on" : "off",
      }))}
      onPressAction={({ nativeEvent }) => {
        const mode = MODES.find((candidate) => candidate === nativeEvent.event);
        if (mode) props.onChange(mode);
      }}
    >
      <ControlPill
        icon={{
          ios: props.mode === "widescreen" ? "aspectratio.fill" : "aspectratio",
          android: "visibility",
        }}
        accessibilityLabel={label}
      />
    </Menu>
  );
}
