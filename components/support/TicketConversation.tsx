"use client";

import { ArrowDown, ArrowUp, ChevronLeft, LockKeyhole, MessageCircle } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TicketThread } from "@/hooks/support/useTicketThread";
import { customerOrderShortNumber } from "@/lib/customer-orders";
import { ticketStatuses } from "@/lib/support/ticketStatuses";
import styles from "./Tickets.module.css";
import { AttachFiles, TicketFiles } from "./TicketFiles";

const formatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
export const ticketDate = (value: string) => formatter.format(new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z"));

export function TicketChatSendButton({ disabled, title }: { disabled: boolean; title: string }) {
  return (
    <Button type="submit" className={styles.send} disabled={disabled} title={title} aria-label={title}>
      <ArrowUp aria-hidden />
    </Button>
  );
}

export function TicketStatus({ status }: { status: string }) {
  return <span className={styles.status} data-status={status}>{ticketStatuses[status]}</span>;
}

const emptyDraft = { message: "", files: [] as File[] };

export function TicketHeader({ onBack, busy, title, detail, status }: {
  onBack: () => void; busy: boolean; title: string; detail?: string; status?: string;
}) {
  return (
    <header className={styles.ticketHeader}>
      <Button variant="ghost" size="icon-lg" aria-label="Назад" disabled={busy} onClick={onBack}>
        <ChevronLeft aria-hidden />
      </Button>
      <div>
        {detail && <small>{detail}</small>}
        <h2 className={styles.title}>{title}</h2>
      </div>
      {status && <TicketStatus status={status} />}
    </header>
  );
}

export function TicketConversation({ id, thread, onBack }: { id: number; thread: TicketThread; onBack?: () => void }) {
  const { mode, data, api, save, busy, loadError, reload } = thread;
  const [writing, setWriting] = useState(mode !== "production");
  const [internal, setInternal] = useState(mode === "production");
  // Never carry private text or files over to the public reply.
  const [drafts, setDrafts] = useState({ internal: emptyDraft, public: emptyDraft });
  const visibility = internal ? "internal" : "public";
  const { message, files } = drafts[visibility];
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const history = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const [unseen, setUnseen] = useState(false);

  function jumpToEnd() {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
    follow.current = true;
    setUnseen(false);
  }

  useLayoutEffect(() => {
    if (follow.current) jumpToEnd();
    else setUnseen(true);
  }, [data?.messages.length]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    function fit() {
      if (!field) return;
      field.style.height = "auto";
      field.style.height = `${Math.min(field.scrollHeight, 132)}px`;
      if (follow.current) jumpToEnd();
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(field);
    window.visualViewport?.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", fit);
    };
  }, [message, writing, visibility, !!data]);

  useLayoutEffect(() => {
    const list = history.current;
    if (!list) return;
    const observer = new ResizeObserver(() => { if (follow.current) jumpToEnd(); });
    observer.observe(list);
    return () => observer.disconnect();
  }, [!!data]);

  async function send() {
    if (!data || busy || !message.trim()) return;
    setError("");
    setNotice("");
    try {
      await save(() => api.reply(id, "messages", {
        expected_version: data.version, message: message.trim(), visibility,
      }, files));
      follow.current = true;
      setDrafts({ ...drafts, [visibility]: emptyDraft });
      setNotice(internal ? "Заметка сохранена" : "Сообщение отправлено");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось отправить сообщение");
    }
  }

  const entries = data ? [{
    id: 0, author_role: data.initial_author, created_at: data.created_at,
    body: data.message, attachments: data.attachments, visibility: "public",
  }, ...data.messages] : [];

  return (
    <section className={styles.thread} data-mode={mode} aria-label={`Переписка по тикету ${id}`}>
      {onBack ? (
        <TicketHeader onBack={onBack} busy={busy} title={data?.subject ?? "Обращение"} status={data?.status}
          detail={`№${id}` + (data?.order_reference ? ` · Заказ №${customerOrderShortNumber(data.order_reference)}` : "")} />
      ) : (
        <div className={styles.meta}>
          {data && <TicketStatus status={data.status} />}
          {mode === "production" && <small>Только для администраторов</small>}
        </div>
      )}
      {loadError && <p className={styles.error} role="alert">{loadError} <Button variant="outline" size="sm" onClick={reload}>Повторить</Button></p>}
      {!data && !loadError && <p role="status">Загружаем переписку…</p>}
      {data && (
        <>
          <ol className={styles.messages} ref={history} aria-label="История сообщений" tabIndex={0}
            onScroll={event => {
              const el = event.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
              if (follow.current) setUnseen(false);
            }}>
            {entries.map(entry => {
              const own = entry.author_role === (mode === "customer" ? "customer" : "admin");
              const note = entry.visibility === "internal";
              return (
                <li key={entry.id} data-own={own} data-internal={note} data-event={entry.author_role === "system"}>
                  <small>
                    {mode !== "customer" && entry.author_role !== "system" && note && <strong>Внутренняя заметка</strong>}
                    <time dateTime={entry.created_at}>{ticketDate(entry.created_at)}</time>
                  </small>
                  <p>{entry.body}</p>
                  <TicketFiles mode={mode} id={id} files={entry.attachments} />
                </li>
              );
            })}
          </ol>
          {unseen && <Button variant="outline" onClick={jumpToEnd}><ArrowDown /> Новые сообщения</Button>}
          {mode === "production" && (
            <Button variant="outline" className={styles.noteToggle} aria-expanded={writing}
              onClick={() => setWriting(!writing)} disabled={busy}>
              <LockKeyhole /> {writing ? "Свернуть заметку" : "Добавить внутреннюю заметку"}
            </Button>
          )}
          {writing && <form className={styles.form} data-internal={internal}
            onSubmit={event => { event.preventDefault(); void send(); }}>
            {mode === "admin" && (
              <div className={styles.switcher} role="group" aria-label="Видимость сообщения">
                {[false, true].map(note => (
                  <button type="button" key={String(note)} aria-pressed={internal === note} disabled={busy}
                    onClick={() => { setInternal(note); setNotice(""); setError(""); }}>
                    {note ? <><LockKeyhole size={15} /> Заметка</> : <><MessageCircle size={15} /> Ответ клиенту</>}
                  </button>
                ))}
              </div>
            )}
            {internal && mode === "admin" && <small>Текст и файлы увидят только администраторы.</small>}
            {mode === "customer" && ["closed", "resolved"].includes(data.status) &&
              <small>Новое сообщение снова откроет обращение.</small>}
            <div className={styles.actions}>
              <AttachFiles compact key={visibility} files={files} disabled={busy}
                onChange={next => setDrafts({ ...drafts, [visibility]: { message, files: next } })} />
              <textarea required maxLength={5000} ref={input} rows={1} readOnly={busy}
                aria-label={internal ? "Внутренняя заметка" : "Сообщение"}
                placeholder={internal ? "Добавьте заметку для команды" : mode === "admin" ? "Напишите клиенту" : "Напиши сообщение"}
                value={message} onChange={event => {
                  setNotice("");
                  setDrafts({ ...drafts, [visibility]: { message: event.target.value, files } });
                }} />
              <TicketChatSendButton disabled={busy || !message.trim()} title={internal ? "Сохранить заметку" : "Отправить сообщение"} />
            </div>
            {notice && <small className="sr-only" role="status">{notice}</small>}
            {error && <p className={styles.error} role="alert">{error}</p>}
          </form>}
        </>
      )}
    </section>
  );
}
