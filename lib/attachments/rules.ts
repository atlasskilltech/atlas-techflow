/**
 * What may be attached to a log entry, and how it is served and mailed. Pure
 * (unit tested); shared by the upload route, the form and the ticket mail.
 */

/** One file at most this big (screenshots and documents, not videos). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Files one save may join to an entry. */
export const MAX_FILES_PER_SAVE = 10;
/** Files one entry may hold in all. */
export const MAX_FILES_PER_RECORD = 30;
/** Bytes of attachments one mail carries; anything over is listed by name instead. */
export const MAIL_ATTACH_BUDGET = 18 * 1024 * 1024;
/** A file uploaded but never saved with an entry is removed after this long. */
export const PENDING_TTL_HOURS = 24;

/** Allowed file types, by extension, with the type they are stored and served as. */
const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  pdf: "application/pdf",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  json: "application/json",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
};

/** For the file picker's `accept`. */
export const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(",");

/** Shown in the form. */
export const ALLOWED_LABEL = "Images, PDF, Word, Excel, PowerPoint, text, CSV, ZIP · up to 10 MB each";

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** The stored type for a file name, or null when the type is not allowed. Never trusts the browser's type. */
export function mimeFor(name: string): string | null {
  return TYPES[extOf(name)] ?? null;
}

export function isImage(mime: string): boolean {
  return mime.startsWith("image/");
}

/** Types a browser may show in the tab (everything else downloads). */
export function servesInline(mime: string): boolean {
  return isImage(mime) || mime === "application/pdf" || mime === "text/plain";
}

/** A file name safe to store and to put in a header: no path, no control characters, not too long. */
export function safeFileName(raw: string, fallbackExt = "png"): string {
  const base = String(raw ?? "").split(/[\\/]/).pop() ?? "";
  let name = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").replace(/\s+/g, " ").trim();
  if (!name || name === "." || name === "..") name = `file.${fallbackExt}`;
  if (name.length > 180) {
    const ext = extOf(name);
    name = `${name.slice(0, 170 - ext.length)}${ext ? `.${ext}` : ""}`;
  }
  return name;
}

/** Why a file can't be attached, or null when it can. */
export function refusal(name: string, size: number): string | null {
  if (!mimeFor(name)) return `“${name}” is not a file type that can be attached. ${ALLOWED_LABEL}.`;
  if (!size) return `“${name}” is empty.`;
  if (size > MAX_FILE_BYTES) return `“${name}” is ${fmtBytes(size)}. The limit is ${fmtBytes(MAX_FILE_BYTES)} per file.`;
  return null;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** The files a mail carries, in order, within the size budget; the rest are only named. */
export function fitMailBudget<T extends { size: number }>(files: T[], budget = MAIL_ATTACH_BUDGET): { attached: T[]; skipped: T[] } {
  const attached: T[] = [];
  const skipped: T[] = [];
  let used = 0;
  for (const f of files) {
    if (used + f.size <= budget) {
      attached.push(f);
      used += f.size;
    } else skipped.push(f);
  }
  return { attached, skipped };
}

/** "raised" for a new entry, "done" when the save resolves it, else "update". */
export type AttachmentStage = "raised" | "update" | "done";

export const STAGE_LABEL: Record<AttachmentStage, string> = {
  raised: "Added when raised",
  update: "Added on update",
  done: "Added when resolved",
};

export function stageFor(isNew: boolean, statusAfter: string, statusBefore: string): AttachmentStage {
  if (isNew) return "raised";
  const after = statusAfter.trim().toLowerCase();
  return after === "done" && after !== statusBefore.trim().toLowerCase() ? "done" : "update";
}

/** Attachment as the browser sees it (never the bytes). */
export interface AttachmentInfo {
  id: string;
  name: string;
  type: string;
  size: number;
  stage: AttachmentStage | null;
  uploadedBy: string;
  uploadedName: string;
  at: string;
}
