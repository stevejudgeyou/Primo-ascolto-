// Step 13: supervisione tra professionisti (tipi e funzioni comuni).
import { router } from "expo-router";

import { ApiError, setPsyToken } from "@/src/api";

export type SupMode = "online" | "di persona";
export type Supervisor = {
  id: string;
  name: string;
  albo_region: string | null;
  approach: string;
  themes: string[];
  modes: SupMode[];
  city: string | null;
  fee_eur: number;
  bio: string;
  sponsored: boolean;
};
export type SupStatus = "pending" | "accepted" | "declined" | "expired";
export type SupRequest = {
  id: string;
  role: "supervisor" | "requester";
  other_name: string;
  mode: SupMode;
  status: SupStatus;
  created_at: string;
  expires_at: string;
  responded_at: string | null;
  fee_eur: number;
  platform_fee_eur: number;
  unread: number;
  reason?: string;
};
export type Offer = {
  active: boolean;
  approach: string;
  themes: string[];
  modes: SupMode[];
  city: string | null;
  fee_eur: number;
  bio: string;
};

export type Group = {
  id: string;
  title: string;
  description: string;
  themes: string[];
  mode: SupMode;
  city: string | null;
  starts_at: string;
  duration_min: number;
  max_participants: number;
  spots_left: number;
  fee_eur: number;
  platform_fee_eur: number;
  supervisor_name: string;
  status: "open" | "cancelled";
  role: "leader" | "participant" | null;
  unread: number;
  participants?: string[];
};

export const STATUS_LABEL: Record<SupStatus, string> = {
  pending: "In attesa di risposta",
  accepted: "Accettata",
  declined: "Rifiutata",
  expired: "Scaduta (48 ore senza risposta)",
};

export function modesLabel(modes: SupMode[], city: string | null): string {
  return modes.map((m) => (m === "di persona" ? `di persona a ${city}` : "online")).join(" · ");
}

/** Errori comuni: accesso scaduto → login; profilo non verificato → messaggio chiaro. */
export async function handlePsyError(e: unknown, setError: (m: string) => void) {
  if (e instanceof ApiError && e.status === 401) {
    await setPsyToken(null);
    router.replace("/psy/login");
    return;
  }
  setError(e instanceof Error ? e.message : String(e));
}
