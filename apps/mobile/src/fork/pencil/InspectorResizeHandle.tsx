import { requireNativeView } from "expo";
import { useGT } from "gt-react-native";
import { StyleSheet, View, type NativeSyntheticEvent, type ViewProps } from "react-native";

const NativeInspectorResizeHandle = requireNativeView<
  ViewProps & {
    readonly currentWidth: number;
    readonly resizeLabel: string;
    readonly resizeValue: string;
    readonly onResize: (event: NativeSyntheticEvent<{ readonly width: number }>) => void;
  }
>("T3PreviewTunnel", "T3InspectorResizeView");

export function InspectorResizeHandle(props: {
  readonly currentWidth: number;
  readonly onResize: (width: number) => void;
}) {
  const gt = useGT();
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.overlay]}>
      <NativeInspectorResizeHandle
        style={styles.handle}
        currentWidth={props.currentWidth}
        resizeLabel={gt("Resize inspector")}
        resizeValue={gt("{width} points wide", { width: Math.round(props.currentWidth) })}
        onResize={({ nativeEvent }) => props.onResize(nativeEvent.width)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { justifyContent: "center", alignItems: "flex-start", zIndex: 100 },
  handle: { width: 10, height: 96 },
});
