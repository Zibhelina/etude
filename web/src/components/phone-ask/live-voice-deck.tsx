import { PhoneVoiceDeck } from "@/components/phone-ask-voice";
import { useVoiceLevels, type VoiceLevels } from "@/lib/use-dictation";

/** Subscribes to the microphone levels here, so they don't redraw the whole page. */
export function LiveVoiceDeck({ levels, ...props }: Omit<React.ComponentProps<typeof PhoneVoiceDeck>, "bars"> & { levels: VoiceLevels }) {
  return <PhoneVoiceDeck {...props} bars={useVoiceLevels(levels)} />;
}
