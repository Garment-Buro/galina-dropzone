"use client";

import { ArrowDown, LockKeyhole, MessageCircle, Send } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TicketThread } from "@/hooks/support/useTicketThread";
import { customerOrderShortNumber } from "@/lib/customer-orders";
import { ticketStatuses } from "@/lib/support/ticketStatuses";
import styles from "./Tickets.module.css";
import { AttachFiles, TicketFiles } from "./TicketFiles";

const authors: Record<string, string> = { customer: "Клиент", admin: "Поддержка", employee: "Сотрудник" };
const formatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
export const ticketDate = (value: string) => formatter.format(new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z"));

export function TicketStatus({ status }: { status: string }) {
  return <span className={styles.status} data-status={status}>{ticketStatuses[status]}</span>;
}

const emptyDraft = { message: "", files: [] as File[] };

export function TicketConversation({ id, thread }: { id: number; thread: TicketThread }) {
  const { mode, data, api, save, busy, connected, loadError } = thread;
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
      field.style.height = (field.scrollHeight + 2) + "px";
      if (follow.current) jumpToEnd();
    }
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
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
      <div className={styles.heading}>
        <div className={styles.meta}>
          {data && <TicketStatus status={data.status} />}
          {mode === "customer" && <small>№{id}{data?.order_reference &&
            ` · Заказ №${customerOrderShortNumber(data.order_reference)}`}</small>}
          {mode === "production" && <small>Только для администраторов</small>}
        </div>
        <small className={styles.connection} data-connected={connected} role="status">
          {connected ? "На связи" : "Подключение…"}
        </small>
      </div>
      {loadError && <p className={styles.error} role="alert">{loadError}</p>}
      {!data && !loadError && <p role="status">Загружаем переписку…</p>}
      {data && (
        <>
          {mode === "customer" && <h2 className={styles.title}>{data.subject}</h2>}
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
                    {entry.author_role !== "system" && <strong>
                      {note ? "Внутренняя заметка" : own && mode === "customer" ? "Ты" : authors[entry.author_role]}
                    </strong>}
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
              <Button type="submit" className={styles.send} title={internal ? "Сохранить заметку" : "Отправить сообщение"} disabled={busy || !message.trim()}
                aria-label={internal ? "Сохранить заметку" : "Отправить сообщение"}>
                <Send aria-hidden />
              </Button>
            </div>
            {notice && <small className="sr-only" role="status">{notice}</small>}
            {error && <p className={styles.error} role="alert">{error}</p>}
          </form>}
        </>
      )}
    </section>
  );
}
