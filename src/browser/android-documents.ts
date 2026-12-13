// Android WebView ignores blob downloads. Let the user choose a document, then
// send bounded chunks so a large backup never becomes one huge bridge message.
export interface AndroidDocuments {
  choose(options: { name: string; mime: string }): Promise<{ cancelled: boolean }>;
  write(options: { data: string }): Promise<void>;
  finish(): Promise<void>;
}

export async function saveAndroidDocument(plugin: AndroidDocuments, blob: Blob, name: string) {
  const mime = blob.type.split(";")[0].trim() || "application/octet-stream";
  if ((await plugin.choose({ name, mime })).cancelled) return;
  try {
    const chunk = 384 * 1024;
    for (let start = 0; start < blob.size; start += chunk) {
      const bytes = new Uint8Array(await blob.slice(start, start + chunk).arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await plugin.write({ data: btoa(text) });
    }
  } finally {
    await plugin.finish();
  }
}
