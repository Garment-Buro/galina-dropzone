"use client";

import { useCallback, useEffect, useState } from "react";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import type { TicketDetail, TicketMode } from "@/lib/api/support";
import { ticketStatuses } from "@/lib/support/ticketStatuses";
import styles from "./Tickets.module.css";
import { AttachFiles, TicketFiles } from "./TicketFiles";
import { customerOrderShortNumber } from "@/lib/customer-orders";

const authors: Record<string, string> = {
  customer: "Клиент",
  admin: "Поддержка",
  employee: "Сотрудник",
  system: "Событие",
};
const date = (value: string) => new Date(value).toLocaleString("ru-RU");

export function TicketConversation({
  id,
  mode,
  version,
  onChanged,
}: {
  id: number;
  mode: TicketMode;
  version?: number;
  onChanged?: () => void;
}) {
  const tickets = useTicketApi(mode);
  const [data, setData] = useState<TicketDetail | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [target, setTarget] = useState("resume");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void tickets.detail(id, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : "Не удалось загрузить тикет",
          );
      });
    return () => controller.abort();
  }, [tickets, id, revision, version]);
  useEffect(() => {
    if (data?.kind === "production_problem") setVisibility("internal");
  }, [data?.kind]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !busy &&
        !message &&
        !files.length &&
        !comment
      )
        reload();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [reload, busy, message, comment, files]);

  async function submit(action: "messages" | "route") {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await tickets.reply(
        id,
        action,
        action === "messages"
          ? {
              expected_version: data.version,
              message: message.trim(),
              visibility:
                data.kind === "production_problem" ? "internal" : visibility,
            }
          : {
              expected_version: data.version,
              target,
              comment: comment.trim(),
            },
        action === "messages" ? files : undefined,
      );
      if (action === "messages") { setMessage(""); setFiles([]); }
      else setComment("");
      setNotice(
        action === "messages"
          ? "Сообщение отправлено"
          : "Решение сохранено, изделие передано",
      );
      reload();
      onChanged?.();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Не удалось сохранить",
      );
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label={`Переписка по тикету ${id}`}>
      <div className={styles.heading}>
        <h3>
          Тикет №{id}
          {data && ` · ${ticketStatuses[data.status]}`}
        </h3>
        <button type="button" disabled={busy} onClick={reload}>
          Обновить
        </button>
      </div>
      {!data && !error && <p role="status">Загружаем переписку…</p>}
      {data && (
        <>
          {mode === "admin" && data.order && (
            <aside className={styles.context}>
              <strong>
                Заказ №{data.order.id} ·{" "}
                {data.order.customer || "Имя не указано"}
              </strong>
              <p>
                {[data.order.email, data.order.phone]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {data.order.items.map((item, i) => (
                <p key={i}>
                  {item.title} · {item.size} · {item.color} · {item.quantity}{" "}
                  шт.
                </p>
              ))}
            </aside>
          )}
          <h4>{data.subject}</h4>
          {mode === "customer" && data.order_reference &&
            <small>Заказ №{customerOrderShortNumber(data.order_reference)}</small>}
          <ol className={styles.messages} aria-label="История сообщений">
            <li>
              <small>
                {authors[data.initial_author]} · {date(data.created_at)}
              </small>
              <p>{data.message}</p>
              <TicketFiles mode={mode} id={id} files={data.attachments} />
            </li>
            {data.messages.map((entry) => (
              <li
                key={entry.id}
                data-internal={entry.visibility === "internal"}
              >
                <small>
                  {authors[entry.author_role]} · {date(entry.created_at)}
                  {entry.visibility === "internal" && " · Внутренняя заметка"}
                </small>
                <p>{entry.body}</p>
                <TicketFiles mode={mode} id={id} files={entry.attachments} />
              </li>
            ))}
          </ol>
          {data.next_after !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const next = await tickets.detail(id, { after: data.next_after });
                  setData({
                    ...next,
                    messages: [...data.messages, ...next.messages],
                  });
                } catch (failure) {
                  setError(
                    failure instanceof Error
                      ? failure.message
                      : "Не удалось загрузить сообщения",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Следующие сообщения
            </button>
          )}
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void submit("messages");
            }}
          >
            {mode === "admin" && data.kind === "support" && (
              <label>
                Видимость сообщения
                <select
                  disabled={busy}
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value)}
                >
                  <option value="public">Ответ участнику тикета</option>
                  <option value="internal">Только администраторам</option>
                </select>
              </label>
            )}
            {mode === "production" && data.kind === "production_problem" && (
              <p>Внутреннее обсуждение между администраторами.</p>
            )}
            <label>
              {visibility === "internal" ? "Внутренняя заметка" : "Сообщение"}
              <textarea
                required
                minLength={1}
                maxLength={5000}
                rows={3}
                disabled={busy}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>
            <AttachFiles files={files} onChange={setFiles} disabled={busy} />
            {mode === "customer" &&
              ["closed", "resolved"].includes(data.status) && (
                <small>Новое сообщение снова откроет обращение.</small>
              )}
            <button
              className={styles.primary}
              disabled={busy || !message.trim()}
              type="submit"
            >
              {busy ? "Сохраняем…" : "Отправить сообщение"}
            </button>
          </form>
          {mode === "production" && !!data.routing_targets?.length && (
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                void submit("route");
              }}
            >
              <h4>Решение по производству</h4>
              <label>
                Куда передать изделие
                <select
                  value={target}
                  disabled={busy}
                  onChange={(event) => setTarget(event.target.value)}
                >
                  {data.routing_targets.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Комментарий к производственному решению
                <textarea
                  required
                  minLength={3}
                  maxLength={1000}
                  rows={3}
                  disabled={busy}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                />
              </label>
              <small>
                Решение закроет проблему и возобновит работу этого изделия.
                Комментарий сохранится в журнале производства. Работники не
                получают доступ к тикету.
              </small>
              <button
                className={styles.primary}
                type="submit"
                disabled={busy || comment.trim().length < 3}
              >
                Передать изделие и решить тикет
              </button>
            </form>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
