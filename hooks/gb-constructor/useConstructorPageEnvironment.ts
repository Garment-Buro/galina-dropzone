"use client";

import { useEffect, useSyncExternalStore } from "react";

const subscribeToDocumentBody = () => () => undefined;
const getDocumentBody = () => document.body;
const getServerDocumentBody = () => null;

export const useConstructorPageEnvironment = () => {
    const portalTarget = useSyncExternalStore(
        subscribeToDocumentBody,
        getDocumentBody,
        getServerDocumentBody,
    );

    useEffect(() => {
        const previousBodyOverflow = document.body.style.overflow;
        const previousHtmlOverflow = document.documentElement.style.overflow;
        const previousBodyOverscroll = document.body.style.overscrollBehavior;
        const previousHtmlOverscroll = document.documentElement.style.overscrollBehavior;

        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";
        document.body.style.overscrollBehavior = "none";
        document.documentElement.style.overscrollBehavior = "none";

        return () => {
            document.body.style.overflow = previousBodyOverflow;
            document.documentElement.style.overflow = previousHtmlOverflow;
            document.body.style.overscrollBehavior = previousBodyOverscroll;
            document.documentElement.style.overscrollBehavior = previousHtmlOverscroll;
        };
    }, []);

    return portalTarget;
};
