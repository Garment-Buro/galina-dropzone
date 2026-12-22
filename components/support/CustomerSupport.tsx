"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import { Button } from "@/components/ui/button";
import profile from "@/components/ui/profile.module.css";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import { useTicketThread } from "@/hooks/support/useTicketThread";
import type { TicketPage } from "@/lib/api/support";
import type { CustomerOrder } from "@/lib/contracts";
import { customerOrderShortNumber, formatCustomerDate } from "@/lib/customer-orders";
import { CreateTicket } from "./CreateTicket";
import { TicketConversation, TicketStatus, ticketDate } from "./TicketConversation";
import styles from "./Tickets.module.css";

function CustomerThread({ id, onBack }: { id: number; onBack: () => void }) {
  const thread = useTicketThread(id, "customer");
  const pane = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const el = pane.current;
      if (!el || viewport.scale !== 1) return;
      el.style.height = viewport.height + "px";
      el.style.top = viewport.offsetTop + "px";
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);
  return (
    <div ref={pane} className={styles.chatPane}>
      <Button variant="ghost" className={styles.back} disabled={thread.busy} onClick={onBack}>
        <ArrowLeft /> Все обращения
      </Button>
      <TicketConversation id={id} thread={thread} />
    </div>
  );
}

export function CustomerSupport({ orders, orderId }: { orders: readonly CustomerOrder[]; orderId?: string }) {
  const linked = orders.find(item => item.id === orderId);
  const tickets = useTicketApi("customer");
  const [page, setPage] = useState<TicketPage>();
  const [selected, setSelected] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");


  useEffect(() => {
    if (selected !== null) return;
    const controller = new AbortController();

    void tickets.list(offset, controller.signal)
      .then(value => {
        if (controller.signal.aborted) return;
        setPage(value);
        setError("");
      })
      .catch(failure => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : "Не удалось загрузить обращения");
      });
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
      {selected !== null && <CustomerThread key={selected} id={selected} onBack={() => setSelected(null)} />}
      <div hidden={selected !== null}>
        <div className={profile.layout}>
          {related && (
            <Button className={styles.continueButton} variant="outline" onClick={() => openThread(related.id)}>
              <span>Продолжить переписку по заказу<strong>{related.subject}</strong></span>
              <ChevronRight />
            </Button>
          )}
          <CabinetPanel className={profile.panel}>
            <CreateTicket
              defaultOpen={Boolean(linked)} orderId={linked?.id}
              orderOptions={orders.map(order => ({
                id: order.id, label: `№${customerOrderShortNumber(order.id)} · ${formatCustomerDate(order.createdAt)}`,
              }))}
              onCreated={id => { changePage(0); setSelected(id); }}
            />
          </CabinetPanel>
          <CabinetPanel className={profile.panel}>
            <div className={styles.heading}>
              <h2 className={styles.title}>Мои обращения</h2>
            </div>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            {!page && !error && <p role="status" className={profile.empty}>Загружаем обращения…</p>}
            {page && !page.items.length && <p className={profile.empty}>Здесь появятся твои вопросы и ответы поддержки.</p>}
            <ul className={styles.list}>
              {page?.items.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={() => openThread(item.id)}>
                    <span className={styles.heading}>
                      <TicketStatus status={item.status} />
                      <time dateTime={item.updated_at}>{ticketDate(item.updated_at)}</time>
                    </span>
                    <strong>{item.subject}</strong>
                    {item.preview && item.preview !== item.subject &&
                      <span className={styles.preview}>{item.preview_author === "admin" ? "Поддержка" : "Ты"} · {item.preview}</span>}
                    <small>№{item.id}{item.order_reference && ` · Заказ №${customerOrderShortNumber(item.order_reference)}`}</small>
                    <ChevronRight aria-hidden size={17} />
                  </button>
                </li>
              ))}
            </ul>
            {page && (offset > 0 || page.next_offset !== null) && (
              <div className={styles.heading}>
                {offset > 0 && <Button variant="outline" onClick={() => changePage(Math.max(0, offset - 30))}>Назад</Button>}
                {page.next_offset !== null && <Button variant="outline" onClick={() => changePage(page.next_offset!)}>Далее</Button>}
              </div>
            )}
          </CabinetPanel>
        </div>
      </div>
    </>
  );
}
