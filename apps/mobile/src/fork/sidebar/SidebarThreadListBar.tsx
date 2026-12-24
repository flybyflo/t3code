import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";
import {
  buildHomeListFilterMenuItems,
  type HomeListFilterMenuEnvironment,
  type HomeListFilterMenuProject,
} from "../../features/home/home-list-filter-menu";
import { workspaceListFilterIcon } from "../../features/layout/workspace/WorkspaceListHeader.types";
import { useWorkspaceCompose } from "../../features/layout/workspace/useWorkspaceCompose";

const ICON_SIZE = 17;

export function SidebarThreadListBar(props: {
  readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
  readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
  readonly selectedEnvironmentId: EnvironmentId | null;
  readonly selectedProjectKey: string | null;
  readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
  readonly onProjectChange: (projectKey: string | null) => void;
  readonly selectionActive?: boolean;
  readonly onToggleSelectionMode?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const compose = useWorkspaceCompose();
  const items = buildHomeListFilterMenuItems(props, m);
  const filterActive = props.selectedEnvironmentId !== null || props.selectedProjectKey !== null;
  const selectedLabels = [
    props.environments.find(
      (environment) => environment.environmentId === props.selectedEnvironmentId,
    )?.label,
    props.projects.find((project) => project.key === props.selectedProjectKey)?.label,
  ].filter((label) => label !== undefined);
  const filterSummary = selectedLabels.length > 0 ? selectedLabels.join(" · ") : null;

  return (
    <View className="mb-1 h-11 flex-row items-center px-2">
      <Menu
        style={{ flexShrink: 1, minWidth: 0 }}
        title={gt`Thread list options`}
        actions={menuActionsFromAppBarItems(items)}
        onPressAction={({ nativeEvent }) => findAppBarMenuItem(items, nativeEvent.event)?.onPress()}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Filter threads`}
          accessibilityValue={filterSummary ? { text: filterSummary } : undefined}
          hitSlop={4}
          className="h-9 min-w-9 shrink flex-row items-center justify-center gap-1.5 active:opacity-60"
        >
          <SymbolView
            name={workspaceListFilterIcon(filterActive)}
            size={ICON_SIZE}
            tintColorClassName={
              filterActive ? "accent-primary-text" : "accent-drawer-foreground-muted"
            }
          />
          {filterSummary ? (
            <Text className="shrink text-xs text-drawer-foreground-muted" numberOfLines={1}>
              {filterSummary}
            </Text>
          ) : null}
        </Pressable>
      </Menu>
      {filterActive ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Reset thread filters`}
          hitSlop={4}
          className="size-9 shrink-0 items-center justify-center active:opacity-60"
          onPress={() => {
            props.onEnvironmentChange(null);
            props.onProjectChange(null);
          }}
        >
          <SymbolView
            name="xmark.circle.fill"
            size={15}
            tintColorClassName="accent-drawer-foreground-muted"
          />
        </Pressable>
      ) : null}
      <View className="flex-1" />
      {props.onToggleSelectionMode ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={props.selectionActive ? gt`Cancel selection` : gt`Select threads`}
          accessibilityState={{ selected: props.selectionActive }}
          hitSlop={4}
          className="size-9 shrink-0 items-center justify-center active:opacity-60"
          onPress={props.onToggleSelectionMode}
        >
          <SymbolView
            name={props.selectionActive ? "checkmark.circle.fill" : "checkmark.circle"}
            size={ICON_SIZE}
            tintColorClassName={
              props.selectionActive ? "accent-primary-text" : "accent-drawer-foreground-muted"
            }
          />
        </Pressable>
      ) : null}
      {compose ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={compose.label}
          hitSlop={4}
          className="size-9 shrink-0 items-center justify-center active:opacity-60"
          onPress={compose.onPress}
        >
          <SymbolView
            name="square.and.pencil"
            size={ICON_SIZE}
            tintColorClassName="accent-drawer-foreground-muted"
          />
        </Pressable>
      ) : null}
    </View>
  );
}
