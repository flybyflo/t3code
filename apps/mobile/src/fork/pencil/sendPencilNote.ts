import {
  CommandId,
  MessageId,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";

import { makeQueuedMessageMetadata } from "../../lib/commandMetadata";
import { convertPastedImagesToAttachments } from "../../lib/composerImages";
import { enqueueThreadOutboxMessage } from "../../state/thread-outbox";
import { scheduleUnusedComposerAttachmentCleanup } from "../../state/use-composer-drafts";
import {
  pencilNoteImages,
  pencilNoteMessage,
  type PencilNote,
  type PencilPage,
} from "./pencilNote";

async function deleteNativeFiles(uris: ReadonlyArray<string>) {
  const { File } = await import("expo-file-system");
  for (const uri of uris) {
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch (error) {
      console.warn("Failed to remove a Pencil note image", uri, error);
    }
  }
}

export async function sendPencilNote(
  thread: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId },
  page: PencilPage,
  note: PencilNote,
) {
  const images = pencilNoteImages(note);
  const uris = images.map((image) => image.uri);
  const { attachments, error } = await convertPastedImagesToAttachments({
    uris,
    previewNames: images.map((image) => image.name),
  }).finally(() => void deleteNativeFiles(uris));
  if (attachments.length !== images.length) {
    scheduleUnusedComposerAttachmentCleanup(attachments);
    throw new Error(error ?? "Could not read a Pencil note image.");
  }
  const metadata = makeQueuedMessageMetadata();
  await enqueueThreadOutboxMessage({
    environmentId: thread.environmentId,
    threadId: thread.threadId,
    messageId: MessageId.make(metadata.messageId),
    commandId: CommandId.make(metadata.commandId),
    text: pencilNoteMessage(note, page),
    attachments,
    restoreToDraft: false,
    dispatchMode: "queue",
    createdAt: metadata.createdAt,
  }).catch((cause: unknown) => {
    scheduleUnusedComposerAttachmentCleanup(attachments);
    throw cause;
  });
}
