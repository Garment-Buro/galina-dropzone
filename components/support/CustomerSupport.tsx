"use client";

import { ChevronLeft, ChevronRight, LifeBuoy, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { CabinetChatHeader, CabinetPanel } from "@/components/partner/cabinet-shell";
import { Button } from "@/components/ui/button";
import profile from "@/components/ui/profile.module.css";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import { useChatViewport } from "@/hooks/support/useChatViewport";
import { useTicketThread } from "@/hooks/support/useTicketThread";
import type { TicketPage } from "@/lib/api/support";
import type { CustomerOrder } from "@/lib/contracts";
import { customerOrderShortNumber, formatCustomerDate } from "@/lib/customer-orders";
import { NewTicketChat } from "./NewTicketChat";
import { TicketConversation, ticketDate } from "./TicketConversation";
import styles from "./Tickets.module.css";

function CustomerThread({ id, onBack }: { id: number; onBack: () => void }) {
  const thread = useTicketThread(id, "customer");
  const pane = useChatViewport();
  return (
    <div ref={pane} className={styles.chatPane}>
      <CabinetChatHeader disabled={thread.busy} onBack={onBack} />
      <TicketConversation id={id} thread={thread} />
    </div>
  );
}

export function CustomerSupport({ orders, orderId }: { orders: readonly CustomerOrder[]; orderId?: string }) {
  const linked = orders.find(item => item.id === orderId);
  const tickets = useTicketApi("customer");
  const [page, setPage] = useState<TicketPage>();
  const [selected, setSelected] = useState<number | "new" | null>(orderId ? "new" : null);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (selected !== null) return;
    const controller = new AbortController();
    setLoading(true);

    void tickets.list(offset, controller.signal, 8)
      .then(value => {
        if (controller.signal.aborted) return;
        setPage(value);
        setError("");
      })
      .catch(failure => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : "Не удалось загрузить обращения");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tickets, offset, revision, selected]);

  useEffect(() => {
    if (selected !== null) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setRevision(n => n + 1);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [selected]);

  const related = linked && page?.items.find(item =>
    item.order_reference === linked.id && ["new", "in_progress"].includes(item.status));

  function openThread(id: number) {
    setSelected(id);
    window.scrollTo(0, 0);
  }

  function changePage(next: number) {
    setPage(undefined);
    setOffset(next);
    window.scrollTo(0, 0);
  }

  return (
    <>
      {selected === "new" && <NewTicketChat
        orderId={linked?.id}
        orderOptions={orders.map(order => ({
          id: order.id, label: `№${customerOrderShortNumber(order.id)} · ${formatCustomerDate(order.createdAt)}`,
        }))}
        onBack={() => setSelected(null)}
        onCreated={id => { changePage(0); setSelected(id); }}
      />}
      {typeof selected === "number" && <CustomerThread key={selected} id={selected} onBack={() => setSelected(null)} />}
      <div hidden={selected !== null}>
        <div className={profile.layout}>
          {related && (
            <Button className={styles.continueButton} variant="outline" onClick={() => openThread(related.id)}>
              <span>Продолжить переписку по заказу<strong>{related.subject}</strong></span>
              <ChevronRight />
            </Button>
          )}
          <CabinetPanel className={profile.panel}>
            <div className={styles.intro}>
              <LifeBuoy aria-hidden className={styles.supportIcon} />
              <div>
                <h2 className={styles.title}>Нужна помощь?</h2>
                <p className={styles.description}>Создай обращение в чате — подскажем по заказу, доставке и другим вопросам.</p>
              </div>
            </div>
            <Button className={styles.newTicketButton} onClick={() => setSelected("new")}>
              <Plus aria-hidden /> Создать обращение
            </Button>
          </CabinetPanel>
          <CabinetPanel className={profile.panel}>
            <div className={styles.heading}>
              <h2 className={styles.title}>Мои обращения</h2>
              {page && page.total !== undefined && <small className={styles.total}>{page.total} всего</small>}
            </div>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            {loading && <p role="status" className={profile.empty}>Загружаем обращения…</p>}
            {!loading && page && !page.items.length && <p className={profile.empty}>Здесь появятся твои вопросы и ответы поддержки.</p>}
            <ul className={styles.ticketCards}>
              {page?.items.map(item => {
                const closed = item.status === "closed" || item.status === "resolved";
                const unread = Boolean(item.has_unread);
                return (
                  <li key={item.id}>
                    <button type="button" className={styles.ticketCard} data-unread={unread} onClick={() => openThread(item.id)}>
                      <span className={styles.ticketCardTop}>
                        <span className={styles.ticketNumber}>Обращение №{item.id}</span>
                        <time dateTime={item.updated_at}>{ticketDate(item.updated_at)}</time>
                      </span>
                      <strong className={styles.ticketSubject}>{item.subject}</strong>
                      <span className={styles.ticketCardBottom}>
                        <span className={styles.ticketContext}>{item.order_reference
                          ? `Заказ №${customerOrderShortNumber(item.order_reference)}` : "Поддержка"}</span>
                        <span className={styles.ticketState} data-state={unread ? "unread" : closed ? "closed" : "active"}>
                          {unread ? (closed ? "Новый ответ · завершено" : "Новый ответ")
                            : item.status === "new" ? "Ждёт поддержки" : closed ? "Завершено" : "В работе"}
                        </span>
                      </span>
                      <ChevronRight aria-hidden size={17} />
                    </button>
                  </li>
                );
              })}
            </ul>
            {page && page.total !== undefined && page.total > 8 && (
              <nav className={styles.pagination} aria-label="Страницы обращений">
                <Button variant="outline" size="sm" disabled={loading || offset === 0}
                  onClick={() => changePage(Math.max(0, offset - 8))}>
                  <ChevronLeft aria-hidden /> Назад
                </Button>
                <span>Страница {Math.floor(offset / 8) + 1} из {Math.ceil(page.total / 8)}</span>
                <Button variant="outline" size="sm" disabled={loading || page.next_offset === null}
                  onClick={() => changePage(page.next_offset!)}>
                  Далее <ChevronRight aria-hidden />
                </Button>
              </nav>
            )}
          </CabinetPanel>
        </div>
      </div>
    </>
  );
}
