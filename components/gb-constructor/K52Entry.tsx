"use client";

import { createContext, useContext, type ReactNode } from "react";

const DirectEntry = createContext(false);

export function K52Entry({ enabled, children }: { enabled: boolean; children: ReactNode }) {
    return <DirectEntry.Provider value={enabled}>{children}</DirectEntry.Provider>;
}

export const useK52Entry = () => useContext(DirectEntry);
