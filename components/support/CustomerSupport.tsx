"use client";
import { useEffect, useState } from "react";
import type { CustomerOrder } from "@/lib/contracts";
import { customerOrderShortNumber, formatCustomerDate } from "@/lib/customer-orders";
import { CreateTicket } from "./CreateTicket";
import { TicketConversation } from "./TicketConversation";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import type { TicketSummary } from "@/lib/api/support";
import { ticketStatuses } from "@/lib/support/ticketStatuses";
import styles from "./Tickets.module.css";

// CustomerCabinet already owns the sign-in flow and the session boundary.
export function CustomerSupport({ orders, orderId }: { orders: readonly CustomerOrder[]; orderId?: string }) {
  const linked = orders.find(item => item.id === orderId);
  const tickets = useTicketApi("customer");
  const [page, setPage] = useState<{
    items: TicketSummary[];
    next_offset: number | null;
  } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (selected !== null) return;
    const controller = new AbortController();
    void tickets.list(offset, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setPage(value);
          setError("");
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : "Не удалось загрузить обращения",
          );
      });
    return () => controller.abort();
  }, [tickets, offset, revision, selected]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setRevision((n) => n + 1);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (selected !== null)
    return (
      <section className={styles.panel}>
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            setRevision((n) => n + 1);
          }}
        >
          Все обращения
        </button>
        <TicketConversation key={selected} id={selected} mode="customer" />
      </section>
    );
  return (
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>Поддержка</h2>
        <button type="button" onClick={() => setRevision((n) => n + 1)}>
          Обновить
        </button>
      </div>
      <p>
        Вопросы по заказу, доставке и работе сайта. Вся переписка сохранится
        здесь.
      </p>
      <CreateTicket
        embedded defaultOpen={Boolean(linked)} orderId={linked?.id}
        orderOptions={orders.map(order => ({
          id: order.id, label: `№${customerOrderShortNumber(order.id)} · ${formatCustomerDate(order.createdAt)}`,
        }))}
        onCreated={(id) => {
          setOffset(0);
          setSelected(id);
          setRevision((n) => n + 1);
        }}
      />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {!page && !error && <p role="status">Загружаем обращения…</p>}
      {page && !page.items.length && (
        <p>Обращений пока нет.</p>
      )}
      <ul className={styles.list}>
        {page?.items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => setSelected(item.id)}>
              <strong>
                №{item.id} · {item.subject}
              </strong>
              <span>
                {ticketStatuses[item.status]}
                {item.order_reference && ` · Заказ №${customerOrderShortNumber(item.order_reference)}`}
              </span>
              <small>
                Обновлено {new Date(item.updated_at).toLocaleString("ru-RU")}
              </small>
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.heading}>
        {offset > 0 && (
          <button
            type="button"
            onClick={() => setOffset(Math.max(0, offset - 30))}
          >
            Назад
          </button>
        )}
        {page?.next_offset !== null && page?.next_offset !== undefined && (
          <button type="button" onClick={() => setOffset(page.next_offset!)}>
            Далее
          </button>
        )}
      </div>
    </section>
  );
}
