import { useAtomValue } from "@effect/atom-react";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { PROJECT_ICON_COLORS } from "@t3tools/shared/mobileTheme";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { useControlTheme } from "../../components/ui/useControlTheme";
import { SettingsSection } from "../../features/settings/components/SettingsSection";
import { SettingsSwitchRow } from "../../features/settings/components/SettingsSwitchRow";
import { THREAD_LIST_GROUP_INSETS } from "../../features/threads/thread-list-row-appearance";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { GROUP_CARD_RADIUS } from "./sidebarDensity";

function useThreadGroupTintEnabled() {
  return useAtomValue(
    mobilePreferencesAtom,
    (prefs) => AsyncResult.isSuccess(prefs) && prefs.value.sidebarThreadGroupTint === true,
  );
}

/** Fills the group's rows with its color, edge to edge, so they read as one card. */
export function ThreadGroupTint(props: {
  readonly icon: ThreadGroup["icon"];
  readonly heading?: boolean;
  readonly end: boolean;
}) {
  const { colorScheme } = useControlTheme();
  const enabled = useThreadGroupTintEnabled();
  const { icon } = props;
  if (!enabled || !icon || icon.kind === "emoji") return null;
  const topRadius = props.heading ? GROUP_CARD_RADIUS : 0;
  const bottomRadius = props.end ? GROUP_CARD_RADIUS : 0;
  return (
    <View
      pointerEvents="none"
      className="absolute inset-y-0"
      style={{
        opacity: colorScheme === "dark" ? 0.1 : 0.08,
        left: -THREAD_LIST_GROUP_INSETS.marginLeft,
        right: props.heading ? 0 : -THREAD_LIST_GROUP_INSETS.marginLeft,
        backgroundColor: PROJECT_ICON_COLORS[icon.color],
        borderTopLeftRadius: topRadius,
        borderTopRightRadius: topRadius,
        borderBottomLeftRadius: bottomRadius,
        borderBottomRightRadius: bottomRadius,
      }}
    />
  );
}

export function ThreadGroupTintSetting() {
  const gt = useGT();
  const enabled = useThreadGroupTintEnabled();
  const save = useAtomCommand(saveMobilePreferences);
  return (
    <SettingsSection>
      <SettingsSwitchRow
        icon="paintbrush"
        label={gt`Group color background`}
        value={enabled}
        onValueChange={(value) => void save({ sidebarThreadGroupTint: value })}
      />
    </SettingsSection>
  );
}
