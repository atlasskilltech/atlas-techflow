"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Download, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, UploadCloud, X } from "lucide-react";
import {
  ACCEPT,
  ALLOWED_LABEL,
  MAX_FILES_PER_SAVE,
  STAGE_LABEL,
  fmtBytes,
  isImage,
  mimeFor,
  refusal,
  type AttachmentInfo,
} from "@/lib/attachments/rules";
import { fmtDateTime } from "@/lib/utils";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";

const base = (ws: string) => `/api/workspace/${encodeURIComponent(ws)}/attachments`;
export const fileUrl = (ws: string, id: string, download = false) => `${base(ws)}/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;

/** A file chosen in the form: uploading, ready (has an id) or failed. */
export interface PendingFile {
  key: string;
  name: string;
  size: number;
  type: string;
  status: "uploading" | "done" | "error";
  id?: string;
  error?: string;
}

/** The ids of the files ready to be saved with the entry. */
export const readyIds = (files: PendingFile[]) => files.filter((f) => f.status === "done" && f.id).map((f) => f.id as string);
export const stillUploading = (files: PendingFile[]) => files.some((f) => f.status === "uploading");

async function upload(ws: string, file: File, name: string): Promise<AttachmentInfo> {
  const body = new FormData();
  body.append("file", file, name);
  const res = await fetch(base(ws), { method: "POST", body });
  if (res.status === 413) throw new Error("The file is too large (the limit is 10 MB).");
  const data = (await res.json().catch(() => ({}))) as { attachment?: AttachmentInfo; error?: string };
  if (!res.ok || !data.attachment) throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
  return data.attachment;
}

/** The files already saved with an entry. */
function useSavedFiles(ws: string, recordId: string | undefined) {
  const [files, setFiles] = useState<AttachmentInfo[] | null>(recordId ? null : []);
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!recordId) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch(`${base(ws)}?recordId=${encodeURIComponent(recordId)}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as { attachments?: AttachmentInfo[] };
        if (live) setFiles(res.ok ? (data.attachments ?? []) : []);
      } catch {
        if (live) setFiles([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [ws, recordId, reloads]);
  return { files, reload: () => setReloads((n) => n + 1), setFiles };
}

function Thumb({ src, type }: { src: string; type: string }) {
  if (isImage(type)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" />;
  }
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-muted">
      {type === "application/pdf" ? <FileText className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
    </div>
  );
}

function SavedRow({ ws, f, canRemove, onRemove }: { ws: string; f: AttachmentInfo; canRemove: boolean; onRemove?: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
      <a href={fileUrl(ws, f.id)} target="_blank" rel="noopener noreferrer">
        <Thumb src={fileUrl(ws, f.id)} type={f.type} />
      </a>
      <div className="min-w-0 flex-1">
        <a
          href={fileUrl(ws, f.id)}
          target="_blank"
          rel="noopener noreferrer"
          className="block truncate text-sm font-medium text-foreground hover:text-primary"
          title={f.name}
        >
          {f.name}
        </a>
        <div className="truncate text-xs text-muted">
          {fmtBytes(f.size)}
          {f.stage ? ` · ${STAGE_LABEL[f.stage]}` : ""}
          {f.uploadedName ? ` · ${f.uploadedName}` : ""} · {fmtDateTime(f.at)}
        </div>
      </div>
      <a
        href={fileUrl(ws, f.id, true)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
        title="Download"
        aria-label={`Download ${f.name}`}
      >
        <Download className="h-4 w-4" />
      </a>
      {canRemove && onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-red/10 hover:text-red"
          title="Remove"
          aria-label={`Remove ${f.name}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ) : null}
    </li>
  );
}

/**
 * The attachments box of the entry form: the files already saved with the entry,
 * and new ones (picked, dropped or pasted as a screenshot) that are saved with it.
 */
export function AttachmentField({
  workspace,
  recordId,
  pending,
  onPendingChange,
  userId,
  isManager,
}: {
  workspace: string;
  recordId?: string;
  pending: PendingFile[];
  onPendingChange: (update: (prev: PendingFile[]) => PendingFile[]) => void;
  userId?: string;
  isManager: boolean;
}) {
  const saved = useSavedFiles(workspace, recordId);
  const confirm = useConfirm();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const addFiles = (list: File[]) => {
    const room = MAX_FILES_PER_SAVE - pending.filter((p) => p.status !== "error").length;
    if (room <= 0) {
      toast.error(`You can attach up to ${MAX_FILES_PER_SAVE} files at a time. Save, then add more.`);
      return;
    }
    if (list.length > room) toast.error(`Only the first ${room} file(s) were added (up to ${MAX_FILES_PER_SAVE} at a time).`);
    for (const file of list.slice(0, room)) {
      // a pasted screenshot arrives as "image.png"; give it a readable name
      const pasted = /^image\.(png|jpe?g|gif|webp)$/i.test(file.name);
      const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const name = pasted || !file.name ? `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}` : file.name;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const why = refusal(name, file.size);
      const entry: PendingFile = { key, name, size: file.size, type: mimeFor(name) ?? file.type, status: why ? "error" : "uploading", error: why ?? undefined };
      onPendingChange((prev) => [...prev, entry]);
      if (why) continue;
      upload(workspace, file, name).then(
        (att) => onPendingChange((prev) => prev.map((p) => (p.key === key ? { ...p, status: "done", id: att.id, name: att.name, type: att.type } : p))),
        (err: unknown) =>
          onPendingChange((prev) =>
            prev.map((p) => (p.key === key ? { ...p, status: "error", error: err instanceof Error ? err.message : "Upload failed." } : p)),
          ),
      );
    }
  };

  // Ctrl+V of a screenshot anywhere in the form adds it (text pastes are left alone).
  const addRef = useRef(addFiles);
  useEffect(() => {
    addRef.current = addFiles;
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      addRef.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const removePending = (p: PendingFile) => {
    onPendingChange((prev) => prev.filter((x) => x.key !== p.key));
    if (p.id) void fetch(fileUrl(workspace, p.id), { method: "DELETE" }).catch(() => undefined);
  };

  const removeSaved = async (f: AttachmentInfo) => {
    const ok = await confirm({ title: "Remove file?", message: `“${f.name}” will be removed from this entry.`, danger: true, confirmLabel: "Remove" });
    if (!ok) return;
    const res = await fetch(fileUrl(workspace, f.id), { method: "DELETE" });
    if (res.ok) {
      saved.setFiles((list) => (list ?? []).filter((x) => x.id !== f.id));
      toast.success("File removed.");
    } else {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(data.error || "Could not remove the file.");
    }
  };

  const savedList = saved.files ?? [];
  return (
    <div className="mt-5">
      <div className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
        <Paperclip className="h-4 w-4 text-muted" /> Attachments
        {savedList.length + pending.length ? <span className="text-xs font-normal text-muted">({savedList.length + pending.filter((p) => p.status !== "error").length})</span> : null}
      </div>

      {recordId && saved.files === null ? (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading files…
        </p>
      ) : null}
      {savedList.length ? (
        <ul className="mb-2 space-y-1.5">
          {savedList.map((f) => (
            <SavedRow key={f.id} ws={workspace} f={f} canRemove={isManager || f.uploadedBy === userId} onRemove={() => void removeSaved(f)} />
          ))}
        </ul>
      ) : null}

      {pending.length ? (
        <ul className="mb-2 space-y-1.5">
          {pending.map((p) => (
            <li
              key={p.key}
              className={`flex items-center gap-3 rounded-lg border px-2.5 py-2 ${p.status === "error" ? "border-red/40 bg-red/5" : "border-primary/30 bg-primary/5"}`}
            >
              {p.status === "done" && p.id ? (
                <Thumb src={fileUrl(workspace, p.id)} type={p.type} />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-muted">
                  {p.status === "uploading" ? <Loader2 className="h-4 w-4 animate-spin" /> : isImage(p.type) ? <ImageIcon className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground" title={p.name}>
                  {p.name}
                </div>
                <div className={`truncate text-xs ${p.status === "error" ? "text-red" : "text-muted"}`}>
                  {p.status === "error" ? p.error : p.status === "uploading" ? `Uploading… ${fmtBytes(p.size)}` : `${fmtBytes(p.size)} · will be saved with this entry`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => removePending(p)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
                aria-label={`Remove ${p.name}`}
                title="Remove"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-4 text-center transition-colors ${
          dragging ? "border-primary bg-primary/10" : "border-border hover:border-primary/50 hover:bg-surface-2/50"
        }`}
      >
        <UploadCloud className="h-5 w-5 text-muted" />
        <div className="text-sm text-foreground">
          <span className="font-medium text-primary">Choose files</span>, drag them here, or paste a screenshot (Ctrl+V)
        </div>
        <div className="text-xs text-muted">{ALLOWED_LABEL}. They are sent with the ticket e-mail.</div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

/** Read-only list of an entry's files (the entry's detail view). */
export function AttachmentList({ workspace, recordId }: { workspace: string; recordId: string }) {
  const { files } = useSavedFiles(workspace, recordId);
  if (!files?.length) return null;
  return (
    <div className="mt-5">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted">
        <Paperclip className="h-3.5 w-3.5" /> Attachments ({files.length})
      </div>
      <ul className="space-y-1.5">
        {files.map((f) => (
          <SavedRow key={f.id} ws={workspace} f={f} canRemove={false} />
        ))}
      </ul>
    </div>
  );
}
