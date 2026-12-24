"use client";

import { useRouter } from "next/navigation";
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

type K52Preview = "open" | "available" | "technical";

function Editor({ k52Preview, k52ChooseBase, k52OrderEnabled, k52QaPrintEnabled, k52QaPngEnabled, ...props }: PartnerConstructorOptions & { k52Preview?: K52Preview; k52ChooseBase?: boolean; k52OrderEnabled?: boolean; k52QaPrintEnabled?: boolean; k52QaPngEnabled?: boolean }) {
    const preview = props.productId === 6 ? k52Preview : undefined;
    const controller = useConstructorPageController({
        ...props,
        focusText: preview && preview !== "available" ? undefined : props.focusText,
        skipInstruction: Boolean(preview && preview !== "available"),
    });
    return <ConstructorWorkspace controller={controller} k52Preview={preview} k52ChooseBase={k52ChooseBase} k52OrderEnabled={Boolean(preview && k52OrderEnabled)} k52QaPrintEnabled={Boolean(preview && k52QaPrintEnabled)} k52QaPngEnabled={Boolean(preview && k52QaPngEnabled)} />;
}

type State = { status: "loading" } | { status: "legacy" }
    | { status: "ready"; options: PartnerConstructorOptions }
    | { status: "error"; message: string; needsLogin: boolean };

export function PartnerConstructorPage({ itemId, focusInscription, resumeDraft, productId, toHome, k52Preview, k52ChooseBase, k52OrderEnabled, k52QaPrintEnabled, k52QaPngEnabled }: {
    toHome: boolean;
    itemId?: string;
    focusInscription: boolean;
    resumeDraft: boolean;
    productId?: number;
    k52Preview?: K52Preview;
    k52ChooseBase?: boolean;
    k52OrderEnabled?: boolean;
    k52QaPrintEnabled?: boolean;
  k52QaPngEnabled?: boolean;
}) {
    const router = useRouter();
    const [state, setState] = useState<State>({ status: "loading" });
    useEffect(() => {
        const operation = new AbortController();
        const { signal } = operation;
        async function open() {
            if (itemId) {
                const restored = await api.partnerConstructor(itemId, signal);
                if (signal.aborted) return;
                if (!("legacy" in restored) && restored.item.status === "published") {
                    router.replace(routes.partnerItem(restored.item.id));
                    return;
                }
                setState("legacy" in restored ? { status: "legacy" } : { status: "ready", options: { guest: false, restored, productId: restored.productId } });
                return;
            }
            const { partner } = await api.session(signal);
            if (signal.aborted) return;
            const guestDraft = resumeDraft && !partner ? readGuestConstructor() : undefined;
            if (resumeDraft && !partner && !guestDraft && readGuestPartnerDraft()) {
                setState({ status: "legacy" });
                return;
            }
            const selectedId = guestDraft?.productId ?? productId;
            if (!selectedId) {
                router.replace(routes.partnerChooseModel);
                return;
            }
            const inscription = toHome || !partner || focusInscription ? readSessionInscription() : "";
            setState({ status: "ready", options: {
                toHome,
                guest: !partner,
                guestDraft,
                productId: selectedId,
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
    }, [itemId, focusInscription, resumeDraft, productId, toHome, router]);

    if (state.status === "ready") return <Editor {...state.options} k52Preview={k52Preview} k52ChooseBase={k52ChooseBase} k52OrderEnabled={k52OrderEnabled} k52QaPrintEnabled={k52QaPrintEnabled} k52QaPngEnabled={k52QaPngEnabled} />;
    if (state.status === "legacy") return <LegacyConstructor itemId={itemId} focusInscription={focusInscription} resumeDraft={resumeDraft} />;
    return <CommerceFrame title="Конструктор" backHref={toHome ? routes.home : routes.partner} backLabel={toHome ? "На главную" : "В кабинет"} surface="cabinet">
        {state.status === "loading" ? <p role="status">Загружаем конструктор…</p> : (
            <div className="grid max-w-md gap-4">
                <CommerceError message={state.message} />
                <ActionLink href={toHome ? routes.home : state.needsLogin ? routes.partnerGuestRegistration : routes.partner}>{toHome ? "На главную" : "В кабинет"}</ActionLink>
            </div>
        )}
    </CommerceFrame>;
}
