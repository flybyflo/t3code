import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { CommandId, MessageId, ThreadId, type EnvironmentId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { msg, useMessages } from "gt-react-native";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Platform } from "react-native";

import type { TunnelWebViewRef } from "../../features/browser/TunnelWebView";
import { m } from "../../i18n/messages";
import { makeQueuedMessageMetadata } from "../../lib/commandMetadata";
import { convertPastedImagesToAttachments } from "../../lib/composerImages";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { useDeviceType } from "../../native/native-layout-metrics";
import { appAtomRegistry } from "../../state/atom-registry";
import { threadComposerErrorsAtom } from "../../state/thread-composer-error";
import { enqueueThreadOutboxMessage, threadOutboxManager } from "../../state/thread-outbox";
import { useEnvironmentThread } from "../../state/threads";
import { scheduleUnusedComposerAttachmentCleanup } from "../../state/use-composer-drafts";
import {
  PENCIL_DELIVERY_GRACE_MS,
  pencilJobViews,
  settlePencilJobs,
  type PencilJob,
  type PencilJobView,
} from "./pencilJobs";
import { PENCIL_REFERENCE_PANE_WIDTH } from "./PencilReferencePane";
import { pencilNoteImageUris, pencilNoteMessage, type PencilNote } from "./pencilNote";

const pencilJobsByThreadKeyAtom = Atom.make<Readonly<Record<string, ReadonlyArray<PencilJob>>>>(
  {},
).pipe(Atom.keepAlive);

const NO_JOBS: ReadonlyArray<PencilJob> = [];
const NO_QUEUED: ReadonlyArray<{ readonly messageId: string }> = [];

function settleSavedPencilJobs(threadKey: string, views: ReadonlyArray<PencilJobView>) {
  const all = appAtomRegistry.get(pencilJobsByThreadKeyAtom);
  const settled = settlePencilJobs(all[threadKey] ?? NO_JOBS, views);
  if (settled !== null)
    appAtomRegistry.set(pencilJobsByThreadKeyAtom, { ...all, [threadKey]: settled });
}

function savePencilJob(threadKey: string, job: PencilJob) {
  const all = appAtomRegistry.get(pencilJobsByThreadKeyAtom);
  const jobs = all[threadKey] ?? NO_JOBS;
  appAtomRegistry.set(pencilJobsByThreadKeyAtom, {
    ...all,
    [threadKey]: jobs.some((entry) => entry.id === job.id)
      ? jobs.map((entry) => (entry.id === job.id ? job : entry))
      : [...jobs, job],
  });
}

async function deletePencilNoteFiles(note: PencilNote) {
  const { File } = await import("expo-file-system");
  for (const uri of pencilNoteImageUris(note)) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch (error) {
      console.warn("Failed to remove a Pencil note image", uri, error);
    }
  }
}

async function sendPencilNote(
  thread: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId },
  note: PencilNote,
): Promise<MessageId> {
  const uris = pencilNoteImageUris(note);
  const { attachments, error } = await convertPastedImagesToAttachments({ uris }).finally(
    () => void deletePencilNoteFiles(note),
  );
  if (attachments.length !== uris.length) {
    scheduleUnusedComposerAttachmentCleanup(attachments);
    throw new Error(error ?? m(msg("Could not read a pasted image.")));
  }
  const metadata = makeQueuedMessageMetadata();
  const messageId = MessageId.make(metadata.messageId);
  await enqueueThreadOutboxMessage({
    environmentId: thread.environmentId,
    threadId: thread.threadId,
    messageId,
    commandId: CommandId.make(metadata.commandId),
    text: pencilNoteMessage(note),
    attachments,
    restoreToDraft: false,
    dispatchMode: "queue",
    createdAt: metadata.createdAt,
  }).catch((cause: unknown) => {
    scheduleUnusedComposerAttachmentCleanup(attachments);
    throw cause;
  });
  return messageId;
}

export function usePencilNotes(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: string | undefined;
  readonly webView: RefObject<TunnelWebViewRef | null>;
}) {
  const { environmentId, threadId, webView } = input;
  const pad = useDeviceType() === "pad";
  const thread =
    Platform.OS === "ios" && pad && threadId !== undefined ? ThreadId.make(threadId) : null;
  const threadKey = thread === null ? null : scopedThreadKey(environmentId, thread);
  const jobs = useAtomValue(pencilJobsByThreadKeyAtom)[threadKey ?? ""] ?? NO_JOBS;
  const watched = jobs.length > 0 ? thread : null;
  const projection = Option.getOrNull(
    useEnvironmentThread(watched === null ? null : environmentId, watched).data,
  );
  const queued =
    useAtomValue(threadOutboxManager.queuedMessagesByThreadKeyAtom)[threadKey ?? ""] ?? NO_QUEUED;
  const composerError = useAtomValue(threadComposerErrorsAtom)[threadKey ?? ""];
  const resolve = useMessages();
  const [now, setNow] = useState(Date.now);
  const views = pencilJobViews(
    {
      jobs,
      thread: projection,
      outbox: {
        queuedMessageIds: queued.map((message) => message.messageId),
        error: composerError,
      },
      now,
    },
    resolve,
  );
  const deliveryDeadline = Math.min(
    ...jobs
      .map((job) =>
        job.phase === "sent" && job.settled === undefined
          ? job.sentAt + PENCIL_DELIVERY_GRACE_MS
          : Infinity,
      )
      .filter((deadline) => deadline > now),
  );
  const [referenceOpen, setReferenceOpen] = useState(false);
  const lastPushedPayload = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the overlay in the native webview paints job states, and a finished note keeps its result after its run or error is gone
  useEffect(() => {
    if (threadKey === null) return;
    settleSavedPencilJobs(threadKey, views);
    const payload = JSON.stringify([threadKey, views]);
    if (payload === lastPushedPayload.current) return;
    lastPushedPayload.current = payload;
    void webView.current?.setPencilJobs(threadKey, views);
  }, [threadKey, views, webView]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer that re-renders when a sent note's delivery grace window ends
  useEffect(() => {
    if (deliveryDeadline === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), deliveryDeadline - Date.now());
    return () => clearTimeout(timer);
  }, [deliveryDeadline]);

  const onPencilNote = (note: PencilNote) => {
    if (thread === null || threadKey === null) {
      void deletePencilNoteFiles(note);
      return;
    }
    savePencilJob(threadKey, { id: note.id, phase: "sending" });
    sendPencilNote({ environmentId, threadId: thread }, note).then(
      (messageId) =>
        savePencilJob(threadKey, { id: note.id, phase: "sent", messageId, sentAt: Date.now() }),
      (error: unknown) =>
        savePencilJob(threadKey, {
          id: note.id,
          phase: "failed",
          reason: errorDisplayMessage(error, m) ?? m(msg("Could not send the note.")),
        }),
    );
  };

  const referenceShown = thread !== null && referenceOpen;
  return {
    enabled: thread !== null,
    webViewProps: {
      pencilEnabled: thread !== null,
      pencilScope: threadKey ?? "",
      onPencilNote,
      style: referenceShown ? { marginRight: PENCIL_REFERENCE_PANE_WIDTH } : undefined,
    },
    referenceOpen: referenceShown,
    toggleReference: () => setReferenceOpen((open) => !open),
  };
}
