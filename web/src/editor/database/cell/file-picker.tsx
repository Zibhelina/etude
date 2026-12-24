import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { dt, isImage, message, strings, useDb } from "../shared";
import { Media } from "./rich-value";
import { type FieldProps, useCurrentIds } from "./value";

export function FilePicker({
  files,
  change,
  cover = false,
  id,
  name,
  current,
}: {
  files: string[];
  current?: () => string[];
  change: (paths: string[]) => void;
  cover?: boolean;
  id?: string;
  name?: string;
}) {
  const { db } = useDb();
  const fallbackId = useId();
  const [busy, setBusy] = useState(false);
  const latest = useRef(files);
  latest.current = files;
  const available = [
    ...new Set(
      db.rows.flatMap((r) => [
        r.cover ?? "",
        ...db.properties.filter((p) => p.type === "files").flatMap((p) => strings(r.props[p.id])),
      ]),
    ),
  ].filter((f) => f.startsWith("files/") && (!cover || isImage(f)) && !files.includes(f));
  return (
    <>
      <label className="db-upload">
        <Plus size={16} />
        {dt("upload")}
        <input
          id={id ?? `db-file-${fallbackId}`}
          name={name ?? "db_file_upload"}
          type="file"
          multiple={!cover}
          disabled={busy}
          accept={cover ? "image/*" : "image/*,video/*,audio/*,application/pdf"}
          onChange={async (e) => {
            const chosen = Array.from(e.target.files ?? []);
            e.target.value = "";
            setBusy(true);
            try {
              const results = await Promise.allSettled(chosen.map((file) => api.uploadMedia(file)));
              const stored = results.flatMap((r) => (r.status === "fulfilled" ? [r.value.file] : []));
              // The list may have changed while the files uploaded.
              if (stored.length) change([...new Set([...(current?.() ?? latest.current), ...stored])]);
              const failed = results.find((r) => r.status === "rejected");
              if (failed) message(failed.reason);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {files.map((f) => (
        <div className="db-line" key={f}>
          <Media file={f} />
          <span className="truncate">{f.slice(-16)}</span>
          <button type="button" title={dt("remove")} onClick={() => change(files.filter((x) => x !== f))}>
            <X size={15} />
          </button>
        </div>
      ))}
      {!!available.length && (
        <div className="db-options">
          {available.map((f) => (
            <button type="button" key={f} className="db-action" onClick={() => change([...files, f])}>
              <Media file={f} preview />
              {f.slice(-16)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function FilesField({ value, change, ...props }: FieldProps) {
  const files = strings(value);
  return <FilePicker files={files} change={change} current={useCurrentIds(props, files)} />;
}
