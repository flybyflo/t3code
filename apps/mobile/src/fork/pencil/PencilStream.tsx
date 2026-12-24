import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { ControlPill } from "../../components/ui/ControlPill";
import * as Dialog from "../../components/ui/Dialog";
import { browserTabUrl } from "../../features/browser/browserTabs";
import { WorkspacePaneDivider } from "../../features/layout/workspace-pane-divider";
import { useDeviceType } from "../../native/native-layout-metrics";
import type { PencilNote } from "./pencilNote";
import { PencilReferencePane } from "./PencilReferencePane";
import { PencilStreamView, type PencilStreamViewRef } from "./PencilStreamView";
import { pencilPagePath } from "./pencilTab";
import { sendPencilNote } from "./sendPencilNote";

const DEFAULT_REFERENCE_FRACTION = 0.36;
const MIN_REFERENCE_WIDTH = 180;
const MIN_PREVIEW_WIDTH = 240;
const MIN_STAGE_WIDTH_FOR_REFERENCE = 420;

interface PencilStream {
  readonly toggle: ReactNode;
  readonly stage: <Page>(render: (page: Page) => ReactNode) => (page: Page) => ReactNode;
}

export function usePencilStream(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tab: PreviewSessionSnapshot | null;
  readonly streaming: boolean;
  readonly pdfUri: string | null;
}): PencilStream {
  const gt = useGT();
  const pad = useDeviceType() === "pad";
  const [stageWidth, setStageWidth] = useState(0);
  const [referenceOpen, setReferenceOpen] = useState(false);
  if (Platform.OS !== "ios" || !pad) return { toggle: null, stage: (render) => render };

  const { environmentId, threadId, tab } = input;
  const enabled = input.streaming && input.pdfUri === null;
  const fitsReference = stageWidth >= MIN_STAGE_WIDTH_FOR_REFERENCE;
  return {
    toggle: fitsReference ? (
      <ControlPill
        icon="sidebar.right"
        accessibilityLabel={referenceOpen ? gt`Hide reference site` : gt`Show reference site`}
        onPress={() => setReferenceOpen((open) => !open)}
      />
    ) : null,
    stage: (render) => (page) => (
      <PencilStage
        environmentId={environmentId}
        threadId={threadId}
        tab={tab}
        enabled={enabled}
        width={stageWidth}
        referenceOpen={fitsReference && referenceOpen}
        onWidth={setStageWidth}
      >
        {render(page)}
      </PencilStage>
    ),
  };
}

function PencilStage(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly tab: PreviewSessionSnapshot | null;
  readonly enabled: boolean;
  readonly width: number;
  readonly referenceOpen: boolean;
  readonly onWidth: (width: number) => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { environmentId, threadId, tab, width } = props;
  const view = useRef<PencilStreamViewRef>(null);
  const [referenceFraction, setReferenceFraction] = useState(DEFAULT_REFERENCE_FRACTION);
  const resizeStartWidth = useRef(0);

  const url = tab === null ? "" : browserTabUrl(tab);
  const viewport = tab?.viewport;
  const fixedViewport = viewport !== undefined && viewport._tag !== "fill" ? viewport : null;
  // Native clears the strokes when this changes. A new viewport setting reflows the page, so it
  // counts as a new page.
  const pageKey = `${pencilPagePath(url)} ${fixedViewport ? `${fixedViewport.width}x${fixedViewport.height}` : "fill"}`;

  const minReferenceWidth = Math.min(MIN_REFERENCE_WIDTH, width / 3);
  const minPreviewWidth = Math.min(MIN_PREVIEW_WIDTH, width / 2);
  const constrainReferenceWidth = (preferredWidth: number) =>
    Math.min(width - minPreviewWidth, Math.max(minReferenceWidth, preferredWidth));
  const referenceWidth = constrainReferenceWidth(width * referenceFraction);

  const send = (note: PencilNote) => {
    sendPencilNote({ environmentId, threadId }, { url, zoom: tab?.zoomFactor ?? 1 }, note).then(
      () => void view.current?.finishNote(note.id, true),
      () => {
        void view.current?.finishNote(note.id, false);
        Dialog.alert(gt`Could not send the note.`);
      },
    );
  };

  return (
    <GestureHandlerRootView
      style={{ flex: 1, flexDirection: "row" }}
      onLayout={({ nativeEvent }) => props.onWidth(nativeEvent.layout.width)}
    >
      <PencilStreamView
        key={tab?.tabId ?? ""}
        ref={view}
        style={{ flex: 1, minWidth: 0 }}
        enabled={props.enabled}
        pageKey={pageKey}
        viewportWidth={fixedViewport?.width ?? 0}
        viewportHeight={fixedViewport?.height ?? 0}
        onPencilNote={({ nativeEvent }) => send(nativeEvent)}
      >
        <View collapsable={false} style={{ flex: 1 }}>
          {props.children}
        </View>
      </PencilStreamView>
      {props.referenceOpen ? (
        <>
          <WorkspacePaneDivider
            accessibilityLabel={gt`Resize detail pane`}
            currentWidth={referenceWidth}
            resizeDirection={-1}
            showGrip
            onResizeStart={() => {
              resizeStartWidth.current = referenceWidth;
            }}
            onResizeBy={(delta) => {
              const next = constrainReferenceWidth(resizeStartWidth.current + delta);
              setReferenceFraction(next / width);
            }}
          />
          <PencilReferencePane width={referenceWidth} />
        </>
      ) : null}
    </GestureHandlerRootView>
  );
}
