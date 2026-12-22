"use client";

import { useId, useLayoutEffect, useState } from "react";
import { routes } from "@/lib/contracts";

type Widget = {
  render: (id: string) => Promise<void>;
  destroy: () => void;
};

type WidgetConstructor = new (options: {
  confirmation_token: string;
  return_url: string;
  error_callback: () => void;
}) => Widget;

declare global {
  interface Window { YooMoneyCheckoutWidget?: WidgetConstructor }
}

let loading: Promise<WidgetConstructor> | undefined;

function loadWidget() {
  if (window.YooMoneyCheckoutWidget) return Promise.resolve(window.YooMoneyCheckoutWidget);
  if (loading) return loading;
  loading = new Promise<WidgetConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    function fail() {
      clearTimeout(timeout);
      script.remove();
      loading = undefined;
      reject(new Error("Не удалось загрузить виджет ЮKassa."));
    }
    const timeout = setTimeout(fail, 15_000);
    script.async = true;
    script.src = "https://yookassa.ru/checkout-widget/v1/checkout-widget.js";
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timeout);
      if (window.YooMoneyCheckoutWidget) resolve(window.YooMoneyCheckoutWidget);
      else fail();
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function CheckoutWidget({ orderId, token, onError }: {
  orderId: string;
  token: string;
  onError: () => void;
}) {
  const id = "checkout-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    let active = true;
    let widget: Widget | undefined;
    let renderTimeout: number | undefined;
    function fail() {
      if (active) onError();
    }
    void loadWidget().then(async (Checkout) => {
      if (!active) return;
      widget = new Checkout({
        confirmation_token: token,
        return_url: new URL(routes.order(orderId) + "?payment=return", window.location.origin).href,
        error_callback: fail,
      });
      renderTimeout = window.setTimeout(fail, 20_000);
      await widget.render(id);
      window.clearTimeout(renderTimeout);
      if (active) setReady(true);
    }).catch(fail);
    return () => {
      active = false;
      window.clearTimeout(renderTimeout);
      widget?.destroy();
    };
  }, [id, orderId, token, onError]);

  return (
    <section aria-label="Оплата через ЮKassa" aria-busy={!ready} className="min-w-0">
      {!ready && <p role="status" className="py-4 text-sm">Загружаем форму оплаты…</p>}
      <div id={id} />
    </section>
  );
}
