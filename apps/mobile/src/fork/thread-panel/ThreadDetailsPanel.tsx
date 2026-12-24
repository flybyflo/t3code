import { useAtomValue } from "@effect/atom-react";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { collectProviderUsageLimits } from "@t3tools/shared/usageLimits";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { PullRequestDiffStats } from "../../features/pull-requests/PullRequestPresentation";
import {
  formatNextScheduledTaskRun,
  formatScheduledTaskInterval,
} from "../../features/settings/scheduledTaskPresentation";
import { openSettings } from "../../features/settings/settings-navigation";
import {
  LinkedPullRequestRow,
  linkedPullRequestKey,
  useLinkedPullRequestLines,
} from "../../features/threads/LinkedPullRequestList";
import type { ThreadDetailScreenProps } from "../../features/threads/ThreadDetailScreen";
import { AccountLimits } from "../../features/usage/UsageLimitsSection";
import { useNowMinuteMs } from "../../lib/clock";
import { useOpenPullRequest } from "../../native/useOpenPullRequest";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useRemoteEnvironmentRuntime } from "../../state/use-remote-environment-registry";
import { vcsEnvironment } from "../../state/vcs";
import { resolveThreadPanelChanges, THREAD_PANEL_WIDTH } from "./threadPanelModel";

const PULL_REQUEST_ROWS = 2;
const AUTOMATION_ROWS = 3;

type Thread = ThreadDetailScreenProps["selectedThread"];

export function ThreadDetailsPanel(
  props: Pick<
    ThreadDetailScreenProps,
    "environmentId" | "threadCwd" | "environmentLabel" | "serverConfig"
  > & { readonly thread: Thread },
) {
  const barOverlap = useBarOverlap();
  const insets = useSafeAreaInsets();
  const environmentLabel = props.environmentLabel ?? props.serverConfig?.environment.label ?? null;
  return (
    <ScrollView
      style={{ width: THREAD_PANEL_WIDTH, flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{
        paddingTop: barOverlap + 8,
        paddingRight: 12,
        paddingBottom: Math.max(insets.bottom, 12),
      }}
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
    >
      <View className="overflow-hidden rounded-2xl border-continuous border border-border-subtle bg-card">
        {environmentLabel ? (
          <PanelRow
            icon={
              <EnvironmentMachineSymbol
                kind={resolveEnvironmentMachineKind(props.serverConfig)}
                size={14}
                tintColorClassName="accent-icon-muted"
              />
            }
            label={environmentLabel}
          />
        ) : null}
        {props.threadCwd ? (
          <GitSection
            environmentId={props.environmentId}
            threadId={props.thread.id}
            cwd={props.threadCwd}
          />
        ) : null}
        <PullRequestSection environmentId={props.environmentId} thread={props.thread} />
        <AutomationsSection environmentId={props.environmentId} threadId={props.thread.id} />
        <UsageSection
          instanceId={props.thread.modelSelection.instanceId}
          model={props.thread.modelSelection.model}
          serverConfig={props.serverConfig}
        />
      </View>
    </ScrollView>
  );
}

function PanelRow(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly detail?: ReactNode;
  readonly trailing?: ReactNode;
  readonly accessibilityLabel?: string;
  readonly onPress?: () => void;
}) {
  const content = (
    <>
      <View className="w-4 items-center">{props.icon}</View>
      <View className="min-w-0 flex-1">
        <Text textRole="footnote" className="font-t3-medium text-foreground" numberOfLines={1}>
          {props.label}
        </Text>
        {props.detail ? (
          <Text textRole="caption" className="text-foreground-muted" numberOfLines={1}>
            {props.detail}
          </Text>
        ) : null}
      </View>
      {props.trailing}
    </>
  );
  if (!props.onPress) {
    return <View className="flex-row items-center gap-2 px-3 py-1.5">{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      onPress={props.onPress}
      className="flex-row items-center gap-2 px-3 py-1.5 active:bg-row-hover"
    >
      {content}
    </Pressable>
  );
}

function PanelIcon(props: { readonly name: AppSymbolName }) {
  return (
    <SymbolView
      name={props.name}
      size={14}
      tintColorClassName="accent-icon-muted"
      type="monochrome"
    />
  );
}

function PanelSection(props: {
  readonly title?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View className="border-t border-border-subtle py-1">
      {props.title ? (
        <View className="flex-row items-center justify-between px-3 pt-1.5 pb-0.5">
          <Text textRole="caption" className="text-foreground-muted">
            {props.title}
          </Text>
          {props.action}
        </View>
      ) : null}
      {props.children}
    </View>
  );
}

function GitSection(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly cwd: string;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  // The same query the thread header reads, so the panel adds no subscription.
  const status = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId: props.environmentId, input: { cwd: props.cwd } }),
  ).data;
  if (!status?.isRepo) return null;
  const changes = resolveThreadPanelChanges(status);
  return (
    <PanelSection>
      <PanelRow
        icon={<PanelIcon name="point.topleft.down.curvedto.point.bottomright.up" />}
        label={status.refName ?? gt`Detached HEAD`}
        accessibilityLabel={gt`Git actions for ${{ branch: status.refName ?? gt`Detached HEAD` }}`}
        trailing={<PanelIcon name="chevron.right" />}
        onPress={() =>
          navigation.navigate("GitOverview", {
            environmentId: String(props.environmentId),
            threadId: String(props.threadId),
          })
        }
      />
      {changes ? (
        <PanelRow
          icon={<PanelIcon name="doc.text" />}
          label={
            changes.kind === "branch"
              ? gt`Changes vs ${{ base: changes.baseRef }}`
              : gt`Uncommitted changes`
          }
          trailing={
            <PullRequestDiffStats
              additions={changes.insertions}
              deletions={changes.deletions}
              compact
            />
          }
          onPress={() =>
            navigation.navigate("ThreadReview", {
              environmentId: props.environmentId,
              threadId: props.threadId,
            })
          }
        />
      ) : null}
    </PanelSection>
  );
}

function PullRequestSection(props: {
  readonly environmentId: EnvironmentId;
  readonly thread: Thread;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const lines = useLinkedPullRequestLines(
    props.thread,
    useRemoteEnvironmentRuntime(props.environmentId),
  );
  const openPullRequest = useOpenPullRequest({ context: props.thread });
  if (lines.length === 0) return null;
  const hiddenCount = lines.length - PULL_REQUEST_ROWS;
  return (
    <PanelSection>
      {lines.slice(0, PULL_REQUEST_ROWS).map((line) => (
        <LinkedPullRequestRow
          key={linkedPullRequestKey(line)}
          line={line}
          separator={false}
          surfaceClassName="text-card"
          openPullRequest={openPullRequest}
          actions={null}
        />
      ))}
      {hiddenCount > 0 ? (
        <PanelRow
          icon={<PanelIcon name="chevron.down" />}
          label={gt`Show ${{ count: hiddenCount }} more`}
          onPress={() =>
            navigation.navigate("ThreadPullRequests", {
              environmentId: String(props.thread.environmentId),
              threadId: String(props.thread.id),
            })
          }
        />
      ) : null}
    </PanelSection>
  );
}

function AutomationsSection(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const now = useNowMinuteMs();
  const tasks = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} }),
  ).data;
  const canOperate = useAtomValue(
    serverEnvironment.setScheduledTaskEnabled.permissionAtom(props.environmentId),
  );
  const setEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "thread panel automation toggle",
    reportFailure: false,
  });
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const threadTasks = tasks?.tasks.filter((task) => task.threadId === props.threadId) ?? [];
  if (threadTasks.length === 0) return null;
  const hiddenCount = threadTasks.length - AUTOMATION_ROWS;

  const toggle = async (task: ScheduledTask, enabled: boolean) => {
    if (!readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)) return;
    setBusyTaskId(task.id);
    const result = await setEnabled({
      environmentId: props.environmentId,
      input: { id: task.id, enabled },
    });
    setBusyTaskId(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      Dialog.alert(gt`Could not update automation`, String(squashAtomCommandFailure(result)));
    }
  };

  return (
    <PanelSection
      title={gt`Automations`}
      action={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Manage scheduled tasks`}
          hitSlop={8}
          onPress={() => openSettings(navigation, "SettingsScheduledTasks")}
          className="active:opacity-60"
        >
          <PanelIcon name="slider.horizontal.3" />
        </Pressable>
      }
    >
      {threadTasks.slice(0, AUTOMATION_ROWS).map((task) => {
        const nextRun = task.nextRunAt ? formatNextScheduledTaskRun(task.nextRunAt, now, m) : null;
        const schedule =
          task.schedule.type === "interval"
            ? formatScheduledTaskInterval(task.schedule.everyMs, m)
            : null;
        return (
          <PanelRow
            key={task.id}
            icon={<PanelIcon name="calendar.badge.clock" />}
            label={task.title}
            detail={
              schedule === null
                ? !task.enabled
                  ? gt({ context: "scheduled task state" })`Paused`
                  : nextRun
                : !task.enabled
                  ? gt`${{ schedule }} · Paused`
                  : nextRun
                    ? gt`${{ schedule }} · ${{ nextRun }}`
                    : schedule
            }
            trailing={
              <ThemedSwitch
                accessibilityLabel={gt`Run ${{ title: task.title }} on schedule`}
                value={task.enabled}
                disabled={!canOperate || busyTaskId !== null}
                onValueChange={(enabled) => void toggle(task, enabled)}
                style={{ transform: [{ scale: 0.7 }] }}
              />
            }
          />
        );
      })}
      {hiddenCount > 0 ? (
        <PanelRow
          icon={<PanelIcon name="chevron.down" />}
          label={gt`Show ${{ count: hiddenCount }} more`}
          onPress={() => openSettings(navigation, "SettingsScheduledTasks")}
        />
      ) : null}
    </PanelSection>
  );
}

function UsageSection(props: {
  readonly instanceId: Thread["modelSelection"]["instanceId"];
  readonly model: string;
  readonly serverConfig: ThreadDetailScreenProps["serverConfig"];
}) {
  const now = useNowMinuteMs();
  const report = collectProviderUsageLimits(
    props.instanceId,
    props.serverConfig?.providers ?? [],
    props.serverConfig?.usageLimitSources ?? [],
    now,
    props.model,
  );
  const accounts = report?.accounts.filter((account) => account.limits) ?? [];
  if (accounts.length === 0) return null;
  return (
    <View className="border-t border-border-subtle">
      {accounts.map((account, index) => {
        const driverLabel = providerClients.get(account.driver)?.label ?? account.driver;
        return (
          <AccountLimits
            key={account.id}
            dense
            first={index === 0}
            driver={account.driver}
            accentColor={account.accentColor}
            label={driverLabel}
            instanceLabel={account.displayName?.trim() || driverLabel}
            detail={account.plan}
            limits={account.limits}
            now={now}
          />
        );
      })}
    </View>
  );
}
