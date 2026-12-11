"use client";

import { useEffect, useState } from "react";
import { ActionLink, CommerceError, CommerceFrame } from "@/components/commerce/frame";
import { Constructor as LegacyConstructor } from "@/components/commerce/constructor";
import { useConstructorPageController, type PartnerConstructorOptions } from "@/hooks/gb-constructor/useConstructorPageController";
import { api, ApiRequestError } from "@/lib/api";
import { routes } from "@/lib/contracts";
import { readGuestPartnerDraft } from "@/lib/guest-partner-draft";
import { readGuestConstructor } from "@/lib/gb-constructor/guest";
import { readSessionInscription } from "@/lib/session-inscription";
import { ConstructorWorkspace } from "./ConstructorWorkspace";
import "./constructor-surface.css";

function Editor(props: PartnerConstructorOptions) {
    return <ConstructorWorkspace controller={useConstructorPageController(props)} />;
}

type State = { status: "loading" } | { status: "legacy" }
    | { status: "ready"; options: PartnerConstructorOptions }
    | { status: "error"; message: string; needsLogin: boolean };

export function PartnerConstructorPage({ itemId, focusInscription, resumeDraft, productId }: {
    itemId?: string;
    focusInscription: boolean;
    resumeDraft: boolean;
    productId?: number;
}) {
    const [state, setState] = useState<State>({ status: "loading" });
    useEffect(() => {
        const operation = new AbortController();
        const { signal } = operation;
        async function open() {
            if (itemId) {
                const restored = await api.partnerConstructor(itemId, signal);
                if (signal.aborted) return;
                setState("legacy" in restored ? { status: "legacy" } : { status: "ready", options: { guest: false, restored } });
                return;
            }
            const { partner } = await api.session();
            if (signal.aborted) return;
            const guestDraft = resumeDraft && !partner ? readGuestConstructor() : undefined;
            if (resumeDraft && !partner && !guestDraft && readGuestPartnerDraft()) {
                setState({ status: "legacy" });
                return;
            }
            const inscription = !partner || focusInscription ? readSessionInscription() : "";
            setState({ status: "ready", options: {
                guest: !partner,
                guestDraft,
                initialProductId: productId,
                focusText: !guestDraft && (inscription || focusInscription) ? inscription : undefined,
            } });
        }
        void open().catch((error: unknown) => {
            if (!signal.aborted) setState({
                status: "error",
                message: error instanceof Error ? error.message : "Не удалось открыть конструктор.",
                needsLogin: error instanceof ApiRequestError && error.status === 401,
            });
        });
        return () => operation.abort();
    }, [itemId, focusInscription, resumeDraft, productId]);

    if (state.status === "ready") return <Editor {...state.options} />;
    if (state.status === "legacy") return <LegacyConstructor itemId={itemId} focusInscription={focusInscription} resumeDraft={resumeDraft} />;
    return <CommerceFrame title="Конструктор" backHref={routes.partner} backLabel="В кабинет" surface="cabinet">
        {state.status === "loading" ? <p role="status">Загружаем конструктор…</p> : (
            <div className="grid max-w-md gap-4">
                <CommerceError message={state.message} />
                <ActionLink href={state.needsLogin ? routes.partnerGuestRegistration : routes.partner}>В кабинет</ActionLink>
            </div>
        )}
    </CommerceFrame>;
}
