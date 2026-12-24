import { useCallback, useRef } from "react";
import type { ComposerEditorHandle } from "@/components/agent/composer-editor";
import { haptic } from "@/lib/haptics";
import type { Dispatch, RefObject, SetStateAction } from "react";

interface ComposerSubmitInput {
  send: () => Promise<void>;
  steer: () => Promise<undefined>;
  canSteer: boolean;
  canSend: boolean;
  setFocused: Dispatch<SetStateAction<boolean>>;
  setComposerOverride: Dispatch<SetStateAction<"open" | "closed" | null>>;
  setFullscreen: Dispatch<SetStateAction<boolean>>;
  editorRef: RefObject<ComposerEditorHandle | null>;
}

export function useComposerSubmit({ send, steer, canSteer, canSend, setFocused, setComposerOverride, setFullscreen, editorRef }: ComposerSubmitInput) {
  const lastSubmitAtRef = useRef(0);
  const handlePrimarySubmit = useCallback(() => {
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 150) return;
    if (canSteer) {
      lastSubmitAtRef.current = now;
      haptic("medium");
      setFullscreen(false);
      steer();
      setComposerOverride(null);
      setFocused(false);
      editorRef.current?.blur();
    } else if (canSend) {
      lastSubmitAtRef.current = now;
      haptic("light");
      setFullscreen(false);
      send();
      setComposerOverride(null);
      setFocused(false);
      editorRef.current?.blur();
    }
  }, [canSteer, canSend, steer, send]);
  return { handlePrimarySubmit };
}
