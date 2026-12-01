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
import { pencilJobViews, settlePencilJobs, type PencilJob, type PencilJobView } from "./pencilJobs";
import { PENCIL_REFERENCE_PANE_WIDTH } from "./PencilReferencePane";
import { pencilNoteImageUris, pencilNoteMessage, type PencilNote } from "./pencilNote";

// Kept for the app session, so a preview opened again repaints the notes it already sent.
const pencilJobsByThreadKeyAtom = Atom.make<Readonly<Record<string, ReadonlyArray<PencilJob>>>>(
  {},
).pipe(Atom.keepAlive);

const NO_JOBS: ReadonlyArray<PencilJob> = [];
const NO_QUEUED: ReadonlyArray<{ readonly messageId: string }> = [];

/** Records finished notes' results, so they outlive their runs in the thread window. */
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

/** The note's PNGs live in the app's caches until they are copied into attachments. */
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

/**
 * Queues the note as the thread's next message through the outbox, like a queued composer send,
 * so it waits behind a running turn instead of steering it. The composer draft is never touched.
 */
async function sendPencilNote(
  thread: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId },
  note: PencilNote,
): Promise<MessageId> {
  const uris = pencilNoteImageUris(note);
  const { attachments, error } = await convertPastedImagesToAttachments({ uris }).finally(
    () => void deletePencilNoteFiles(note),
  );
  // The message numbers its images, so a missing one would point the agent at the wrong picture.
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

/**
 * Pencil notes on a thread's localhost preview: on an iPad with a thread to send them to, the
 * webview takes Pencil ink, each note becomes a queued message, and its run's progress is painted
 * back onto the page.
 */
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
  // Only a thread with notes in flight needs its live runs.
  const watched = jobs.length > 0 ? thread : null;
  const projection = Option.getOrNull(
    useEnvironmentThread(watched === null ? null : environmentId, watched).data,
  );
  const queued =
    useAtomValue(threadOutboxManager.queuedMessagesByThreadKeyAtom)[threadKey ?? ""] ?? NO_QUEUED;
  const composerError = useAtomValue(threadComposerErrorsAtom)[threadKey ?? ""];
  const resolve = useMessages();
  const views = pencilJobViews(
    {
      jobs,
      thread: projection,
      outbox: {
        queuedMessageIds: queued.map((message) => message.messageId),
        error: composerError,
      },
    },
    resolve,
  );
  const [referenceOpen, setReferenceOpen] = useState(false);
  // Streamed text re-renders often while the pill's sentence stays the same.
  const pushed = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the overlay in the native webview paints job states, and a finished note keeps its result after its run or error is gone
  useEffect(() => {
    if (threadKey === null) return;
    settleSavedPencilJobs(threadKey, views);
    // The list is the whole truth for this thread, so an empty one clears the page's old notes.
    const payload = JSON.stringify(views);
    if (payload === pushed.current) return;
    pushed.current = payload;
    void webView.current?.setPencilJobs(views);
  }, [threadKey, views, webView]);

  const onPencilNote = (note: PencilNote) => {
    if (thread === null || threadKey === null) {
      void deletePencilNoteFiles(note);
      return;
    }
    savePencilJob(threadKey, { id: note.id, phase: "sending" });
    sendPencilNote({ environmentId, threadId: thread }, note).then(
      (messageId) => savePencilJob(threadKey, { id: note.id, phase: "sent", messageId }),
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
      // The page keeps each note's geometry under this key, so another thread's notes stay apart.
      pencilScope: threadKey ?? "",
      onPencilNote,
      // The reference pane sits beside the page, so the page gives up that width.
      style: referenceShown ? { marginRight: PENCIL_REFERENCE_PANE_WIDTH } : undefined,
    },
    /** A loaded page starts with no job states; call on each navigation report. */
    onNavigation: (navigation: { readonly loading: boolean }) => {
      if (navigation.loading || thread === null) return;
      pushed.current = JSON.stringify(views);
      void webView.current?.setPencilJobs(views);
    },
    referenceOpen: referenceShown,
    toggleReference: () => setReferenceOpen((open) => !open),
  };
}
