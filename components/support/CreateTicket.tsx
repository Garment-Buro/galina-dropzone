"use client";
import { useState } from "react";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import styles from "./Tickets.module.css";
import { AttachFiles } from "./TicketFiles";

export function CreateTicket({
  admin = false,
  customerUserId,
  defaultOpen = false,
  embedded = false,
  orderOptions,
  orderId,
  showToggle = true,
  onCreated,
}: {
  admin?: boolean;
  customerUserId?: number;
  defaultOpen?: boolean;
  embedded?: boolean;
  orderOptions?: { id: number | string; label: string }[];
  orderId?: number | string;
  showToggle?: boolean;
  onCreated: (id: number) => void;
}) {
  const tickets = useTicketApi(admin ? "admin" : "customer");
  const [open, setOpen] = useState(defaultOpen);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [order, setOrder] = useState(orderId ? String(orderId) : "");
  const [customer, setCustomer] = useState(
    customerUserId ? String(customerUserId) : "",
  );
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className={styles.panel} data-embedded={embedded || undefined}>
      {showToggle && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open
            ? "Свернуть форму"
            : admin
              ? "Написать клиенту"
              : "Создать обращение"}
        </button>
      )}
      {open && (
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              const item = await tickets.create({
                subject: subject.trim(),
                message: message.trim(),
                order_id: order ? (admin ? Number(order) : order) : null,
                ...(admin
                  ? { customer_user_id: customer ? Number(customer) : null }
                  : {}),
              }, files);
              setFiles([]);
              setMessage("");
              setSubject("");
              setOpen(false);
              onCreated(item.id);
            } catch (failure) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Не удалось создать тикет",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Тема
            <input
              required
              maxLength={255}
              value={subject}
              disabled={busy}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label>
            Номер заказа {admin ? "" : "(необязательно)"}
            {orderOptions ? (
              <select
                value={order}
                disabled={busy || !!orderId}
                required={admin && !customerUserId}
                onChange={(event) => setOrder(event.target.value)}
              >
                <option value="">
                  {customerUserId || !admin
                    ? "Без привязки к заказу"
                    : "Выберите заказ"}
                </option>
                {orderOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                min={1}
                step={1}
                value={order}
                disabled={busy || !!orderId}
                onChange={(event) => setOrder(event.target.value)}
              />
            )}
          </label>
          {admin && !orderId && !customerUserId && (
            <label>
              Номер клиента (если нет заказа)
              <input
                type="number"
                min={1}
                step={1}
                value={customer}
                disabled={busy}
                onChange={(event) => setCustomer(event.target.value)}
              />
            </label>
          )}
          <label>
            {admin ? "Сообщение клиенту" : "Что произошло"}
            <textarea
              required
              minLength={3}
              maxLength={5000}
              rows={4}
              value={message}
              disabled={busy}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <AttachFiles files={files} onChange={setFiles} disabled={busy} />
          {admin && (
            <small>
              Сообщение появится в личном кабинете клиента, в разделе
              «Поддержка».
            </small>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <button
            type="submit"
            className={styles.primary}
            disabled={
              busy ||
              !subject.trim() ||
              message.trim().length < 3 ||
              (admin && !order && !customer)
            }
          >
            {busy ? "Создаём…" : "Отправить обращение"}
          </button>
        </form>
      )}
    </section>
  );
}
