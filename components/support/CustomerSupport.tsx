"use client";

import { ChevronLeft, ChevronRight, LifeBuoy, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { Button } from "@/components/ui/button";
import profile from "@/components/ui/profile.module.css";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import { useChatViewport } from "@/hooks/support/useChatViewport";
import { useTicketThread } from "@/hooks/support/useTicketThread";
import type { TicketPage } from "@/lib/api/support";
import type { CustomerOrder } from "@/lib/contracts";
import { customerOrderShortNumber, formatCustomerDate } from "@/lib/customer-orders";
import { NewTicketChat } from "./NewTicketChat";
import { TicketConversation, TicketStatus, ticketDate } from "./TicketConversation";
import styles from "./Tickets.module.css";

function CustomerThread({ id, onBack }: { id: number; onBack: () => void }) {
  const thread = useTicketThread(id, "customer");
  const pane = useChatViewport();
  return (
    <div ref={pane} data-cabinet-chat className={styles.chatPane}>
      <TicketConversation id={id} thread={thread} onBack={onBack} />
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
            <Button className={styles.continueButton} variant="ghost" onClick={() => openThread(related.id)}>
              <span>Продолжить переписку по заказу<strong>{related.subject}</strong></span>
              <ChevronRight />
            </Button>
          )}
          <CabinetPanel className={styles.panel}>
            <div className={styles.intro}>
              <LifeBuoy aria-hidden className={styles.supportIcon} />
              <div>
                <h2 className={styles.title}>Нужна помощь?</h2>
                <p className={styles.description}>Напиши нам о заказе, доставке или возврате.</p>
              </div>
            </div>
            <Button className={styles.newTicketButton} onClick={() => setSelected("new")}>
              <Plus aria-hidden /> Создать обращение
            </Button>
          </CabinetPanel>
          <CabinetPanel className={styles.ticketList}>
            <div className={styles.heading}>
              <h2 className={styles.title}>Мои обращения</h2>
              {page && page.total !== undefined && <small className={styles.total}>{page.total} всего</small>}
            </div>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            {loading && !page && <p role="status" className={profile.empty}>Загружаем обращения…</p>}
            {!loading && page && !page.items.length && <p className={profile.empty}>Здесь появятся твои вопросы и ответы поддержки.</p>}
            <ul className={styles.ticketCards}>
              {page?.items.map(item => (
                <li key={item.id}>
                  <button type="button" className={styles.ticketCard} onClick={() => openThread(item.id)}>
                    <span className={styles.ticketCopy}>
                      <span className={styles.ticketMeta}>
                        <span><span className="sr-only">Обращение </span>№{item.id}</span>
                        {item.order_reference && <span>Заказ №{customerOrderShortNumber(item.order_reference)}</span>}
                        <time dateTime={item.updated_at}>{ticketDate(item.updated_at)}</time>
                      </span>
                      <span className={styles.ticketLine}>
                        <span className={styles.ticketSubject}>{item.subject}</span>
                        <TicketStatus status={item.status} />
                      </span>
                      {item.has_unread && <span className={styles.unread}>Новый ответ</span>}
                    </span>
                    <ChevronRight aria-hidden size={17} />
                  </button>
                </li>
              ))}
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
