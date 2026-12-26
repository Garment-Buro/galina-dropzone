"use client";

import { Paperclip, X } from "lucide-react";
import { useState } from "react";
import { ticketRoot, type TicketFile, type TicketMode } from "@/lib/api/support";
import { attachmentLimit, attachmentTypes, checkAttachments } from "@/lib/support/attachments";
import styles from "./Tickets.module.css";

export function AttachFiles({ files, onChange, disabled, compact }: {
  files: File[]; onChange: (files: File[]) => void; disabled: boolean; compact?: boolean;
}) {
  const [error, setError] = useState("");
  return (
    <div className={styles.attachments}>
      <label className={styles.attach}>
        <Paperclip aria-hidden size={compact ? 22 : 16} /> {!compact && "Прикрепить файлы"}
        <input aria-label="Прикрепить файлы" type="file" multiple accept={attachmentTypes.join(",")} disabled={disabled || files.length === attachmentLimit}
          onChange={event => {
            const next = [...files, ...Array.from(event.currentTarget.files ?? [])];
            event.currentTarget.value = "";
            const problem = checkAttachments(next);
            setError(problem ?? "");
            if (!problem) onChange(next);
          }} />
      </label>
      {error && <small role="alert" className={styles.error}>{error}</small>}
      {files.map((file, index) => (
        <span key={index}>
          {file.name}
          <button type="button" disabled={disabled} aria-label={`Убрать ${file.name}`}
            onClick={() => { setError(""); onChange(files.filter((_, n) => n !== index)); }}>
            <X size={14} aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

export function TicketFiles({ mode, id, files }: { mode: TicketMode; id: number; files?: TicketFile[] }) {
  if (!files?.length) return null;
  return (
    <div className={styles.attachments}>
      {files.map(file => (
        <a key={file.id} href={`/api${ticketRoot(mode)}/${id}/files/${file.id}`} download>
          <Paperclip size={16} aria-hidden /> {file.name} ({Math.ceil(file.size / 1024)} КБ)
        </a>
      ))}
    </div>
  );
}
