"use client";
import { ArrowUp, LifeBuoy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RowIcon } from "@/components/ui/profile-ui";
import { useState } from "react";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import styles from "./Tickets.module.css";
import { AttachFiles } from "./TicketFiles";

export function CreateTicket({
  admin = false,
  customerUserId,
  defaultOpen = false,
  orderOptions,
  orderId,
  showToggle = true,
  onCreated,
}: {
  admin?: boolean;
  customerUserId?: number;
  defaultOpen?: boolean;
  orderOptions: { id: number | string; label: string }[];
  orderId?: number | string;
  showToggle?: boolean;
  onCreated: (id: number) => void;
}) {
  const tickets = useTicketApi(admin ? "admin" : "customer");
  const [open, setOpen] = useState(defaultOpen);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [order, setOrder] = useState(orderId ? String(orderId) : "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className={styles.panel}>
      {showToggle && (
        <>
          <div className={styles.intro}>
            <RowIcon icon={LifeBuoy} />
            <div>
              <h2 className={styles.title}>{open ? "Новое обращение" : "Чем помочь?"}</h2>
              {!open && <p>Напиши нам о заказе, доставке или работе сайта.</p>}
            </div>
            {open && <Button variant="ghost" size="icon-lg" disabled={busy} aria-label="Свернуть форму"
              onClick={() => setOpen(false)}><X /></Button>}
          </div>
          {!open && <Button className={styles.primary} onClick={() => setOpen(true)}>
            <Plus /> Создать обращение
          </Button>}
        </>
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
                subject: subject.trim() || message.trim().replace(/\s+/g, " ").slice(0, 80),
                message: message.trim(),
                order_id: order ? (admin ? Number(order) : order) : null,
                ...(admin
                  ? { customer_user_id: customerUserId ?? null }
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
                  : "Не удалось создать обращение",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {admin ? "Тема" : "Тема (необязательно)"}
            <input
              required={admin}
              maxLength={255}
              placeholder="Например, замена размера"
              value={subject}
              disabled={busy}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          {orderOptions.length > 0 && (
            <label>
              {orderId ? "Заказ" : "Заказ (необязательно)"}
              <select value={order} disabled={busy || !!orderId}
                required={admin && !customerUserId}
                onChange={event => setOrder(event.target.value)}>
                <option value="">Без привязки к заказу</option>
                {orderOptions.map(option =>
                  <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
          )}
          <label>
            {admin ? "Сообщение клиенту" : "Что произошло"}
            <textarea
              required
              minLength={3}
              maxLength={5000}
              rows={4}
              placeholder={admin ? "Напишите клиенту" : "Расскажи подробнее, чтобы мы могли помочь"}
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
          <Button
            type="submit"
            loading={busy}
            className={styles.primary}
            disabled={
              busy ||
              (admin && !subject.trim()) ||
              message.trim().length < 3 ||
              (admin && !order && !customerUserId)
            }
          >
            <ArrowUp aria-hidden /> {admin ? "Отправить клиенту" : "Отправить обращение"}
          </Button>
        </form>
      )}
    </section>
  );
}
