import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { CLOUD_SPEECH_LABELS } from "@t3tools/contracts/speech";
import { useGT } from "gt-react-native";
import { useState } from "react";

import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { CloudVoiceSheet } from "../../features/settings/CloudVoiceSection";
import { SettingsSection } from "../../features/settings/components/SettingsSection";
import {
  cloudVoiceConnectionAtom,
  hasEnvironmentVoiceCapture,
  voiceGrantAtom,
} from "../../features/voice-input/voiceDestination";
import { type EnvironmentPresentation, useEnvironments } from "../../state/environments";

/** API-key transcription through each environment, listed beside the other destinations. */
export function CloudVoiceDestinations() {
  const gt = useGT();
  const destination = useAtomValue(voiceGrantAtom)?.destination;
  const { environments } = useEnvironments();
  const [openId, setOpenId] = useState<EnvironmentId | null>(null);
  if (!hasEnvironmentVoiceCapture) return null;

  const activeFor = (id: EnvironmentId) =>
    destination?.kind === "cloud" && destination.environmentId === id ? destination : null;
  const listed = environments.filter(
    (environment) =>
      environment.serverConfig?.environment.capabilities.cloudVoiceTranscription === true ||
      activeFor(environment.environmentId) !== null,
  );
  const open = listed.find((environment) => environment.environmentId === openId);
  if (listed.length === 0) return null;

  return (
    <>
      <SettingsSection title={gt`Cloud providers`}>
        {listed.map((environment, index) => (
          <CloudVoiceDestinationRow
            key={environment.environmentId}
            environment={environment}
            active={activeFor(environment.environmentId)}
            separated={index > 0}
            onPress={() => setOpenId(environment.environmentId)}
          />
        ))}
      </SettingsSection>
      {open ? (
        <CloudVoiceSheet
          environment={open}
          active={activeFor(open.environmentId)}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </>
  );
}

function CloudVoiceDestinationRow(props: {
  readonly environment: EnvironmentPresentation;
  readonly active: Parameters<typeof CloudVoiceSheet>[0]["active"];
  readonly separated: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { active, environment } = props;
  const usable = useAtomValue(cloudVoiceConnectionAtom(environment.environmentId)) !== null;
  return (
    <ListChoiceRow
      label={gt`Cloud via ${{ environment: environment.label }}`}
      description={
        !usable
          ? gt`Not connected`
          : active
            ? `${CLOUD_SPEECH_LABELS[active.provider]}${active.provider === "openrouter" ? ` · ${active.model}` : ""}`
            : gt`Use your own API key`
      }
      selected={active !== null}
      separated={props.separated}
      disabled={!usable}
      onPress={props.onPress}
    />
  );
}
