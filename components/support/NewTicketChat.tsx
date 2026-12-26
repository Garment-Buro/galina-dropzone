"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useChatViewport } from "@/hooks/support/useChatViewport";
import { useTicketApi } from "@/hooks/support/useTicketApi";
import { CabinetChatHeader } from "@/components/partner/cabinet-shell";
import styles from "./Tickets.module.css";
import { AttachFiles } from "./TicketFiles";
import { TicketChatSendButton } from "./TicketConversation";

const topics = ["Вопрос по заказу", "Доставка", "Возврат или обмен", "Другое"];

type OrderOption = { id: number | string; label: string };

export function NewTicketChat({
  orderId,
  orderOptions,
  onBack,
  onCreated,
}: {
  orderId?: number | string;
  orderOptions: OrderOption[];
  onBack: () => void;
  onCreated: (id: number) => void;
}) {
  const tickets = useTicketApi("customer");
  const pane = useChatViewport();
  const [topic, setTopic] = useState("");
  const [order, setOrder] = useState(orderId ? String(orderId) : "");
  const [orderChosen, setOrderChosen] = useState(Boolean(orderId) || orderOptions.length === 0);
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !topic || !message.trim() || message.trim().length < 3) return;
    setBusy(true);
    setError("");
    try {
      const item = await tickets.create({
        subject: topic,
        message: message.trim(),
        order_id: order || null,
      }, files);
      onCreated(item.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось создать обращение");
      setBusy(false);
    }
  }

  const orderLabel = orderOptions.find(option => String(option.id) === order)?.label;

  return (
    <div ref={pane} className={`${styles.chatPane} ${styles.newTicketPane}`}>
      <CabinetChatHeader disabled={busy} onBack={onBack} />
      <section className={`${styles.thread} ${styles.newTicketThread}`} aria-label="Новое обращение в поддержку">
        <header className={styles.newTicketHeader}>
          <span className={styles.supportAvatar} aria-hidden>АК</span>
          <div><strong>Ателье Коллаба</strong><small>Создание обращения</small></div>
        </header>
        <ol className={`${styles.messages} ${styles.intakeMessages}`} aria-label="Создание обращения">
          <li><p>Привет! Помогу передать вопрос команде поддержки. С чего начнём?</p></li>
          {topic ? <li data-own="true"><p>{topic}</p></li> : (
            <li className={styles.quickReplies}>
              <p>Выбери тему обращения:</p>
              <div role="group" aria-label="Тема обращения">
                {topics.map(item => <Button key={item} type="button" variant="outline" onClick={() => setTopic(item)}>{item}</Button>)}
              </div>
            </li>
          )}
          {topic && orderOptions.length > 0 && <>
            <li><p>Это связано с каким-нибудь заказом?</p></li>
            {orderChosen ? <li data-own="true"><p>{orderLabel ?? "Без привязки к заказу"}</p></li> : (
              <li className={styles.quickReplies}>
                <p>Выбери заказ или продолжи без него:</p>
                <div role="group" aria-label="Выбрать заказ">
                  {orderOptions.map(option => <Button key={option.id} type="button" variant="outline"
                    onClick={() => { setOrder(String(option.id)); setOrderChosen(true); }}>{option.label}</Button>)}
                  <Button type="button" variant="outline" onClick={() => { setOrder(""); setOrderChosen(true); }}>Без заказа</Button>
                </div>
              </li>
            )}
          </>}
          {topic && orderChosen && <li><p>Расскажи, пожалуйста, подробнее. Можно сразу приложить фото или файл.</p></li>}
        </ol>
        {topic && orderChosen && <form className={`${styles.form} ${styles.newTicketForm}`} onSubmit={event => void submit(event)}>
          <div className={styles.actions}>
            <AttachFiles compact files={files} disabled={busy} onChange={setFiles} />
            <textarea required minLength={3} maxLength={5000} rows={1} readOnly={busy}
              aria-label="Опиши свой вопрос" placeholder="Напиши сообщение…" value={message}
              onChange={event => setMessage(event.target.value)} />
            <TicketChatSendButton disabled={busy || message.trim().length < 3} title="Создать обращение" />
          </div>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <small>После отправки можно будет продолжить общение в этом чате.</small>
        </form>}
      </section>
    </div>
  );
}
