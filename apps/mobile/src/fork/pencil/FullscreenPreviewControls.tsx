import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";

export function FullscreenPreviewControls(props: { readonly children: ReactNode }) {
  const gt = useGT();
  const { bottom } = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  return (
    <KeyboardStickyView
      pointerEvents="box-none"
      offset={{ opened: bottom }}
      style={{ position: "absolute", bottom: bottom + 12, left: 12, right: 12 }}
    >
      <View className="flex-row items-center justify-end gap-2" pointerEvents="box-none">
        {open ? (
          <GlassSurface
            chrome="none"
            tintColor={null}
            className="min-w-0 flex-1"
            style={{ borderRadius: 28 }}
          >
            {props.children}
          </GlassSurface>
        ) : null}
        <Pressable
          accessibilityLabel={gt("Browser tab options")}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
        >
          <GlassSurface
            chrome="none"
            tintColor={null}
            isInteractive
            className="size-12 items-center justify-center"
            style={{ borderRadius: 24 }}
          >
            <SymbolView
              name={open ? "chevron.down" : "ellipsis"}
              size={20}
              tintColorClassName="accent-foreground"
            />
          </GlassSurface>
        </Pressable>
      </View>
    </KeyboardStickyView>
  );
}
