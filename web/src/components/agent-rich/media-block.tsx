import { useContext } from "react";
import { isLocalPath } from "@/lib/agent-rich";
import { RichContext, shownUrl } from "./host.ts";
import { FileLink, Missing, Pdf, Picture, Video, VoicePlayer, fileName, mediaKind } from "./media.tsx";
import { FileWidget, UrlWidget } from "./widgets.tsx";

export function Media({ src, alt }: { src: string; alt: string }) {
  const host = useContext(RichContext);
  const url = shownUrl(host, src);
  const name = alt || fileName(src);
  switch (mediaKind(src)) {
    case "image":
      return <Picture src={url} alt={alt} />;
    case "audio":
      return <VoicePlayer src={url} name={name} />;
    case "video":
      return <Video src={url} />;
    case "pdf":
      return <Pdf src={url} name={name} />;
    case "html":
      return isLocalPath(src) ? <FileWidget src={url} /> : <UrlWidget url={src} />;
    default:
      return isLocalPath(src) ? <Missing name={name} /> : <FileLink src={url} name={name} />;
  }
}
