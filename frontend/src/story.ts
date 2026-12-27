import type { Band } from "@/src/components/hours";

// I 12 spunti, nell'ordine indicato. Scorrono da soli ogni 75 secondi (12 x 75s = 15 minuti).
export const PROMPTS = [
  "Cosa ti ha spinto a cercare aiuto proprio adesso?",
  "Da quanto tempo va avanti questa situazione?",
  "C'è un momento della giornata più difficile degli altri?",
  "Come vanno il sonno, il lavoro o lo studio?",
  "Chi ti sta vicino in questo periodo?",
  "Cosa ti fa stare meglio, anche solo un po'?",
  "Hai già parlato con uno psicologo? Com'è andata?",
  "Cosa vorresti che cambiasse?",
  "Cosa ti aspetti da questo percorso?",
  "Hai preferenze sullo psicologo?",
  "Preferisci incontri online o di persona? In che città?",
  "Quanto puoi spendere a seduta?",
];

export const PROMPT_EVERY_S = 75;
export const MAX_STORY_S = 15 * 60;

export function fmt(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export type TextPart = { idx: number; start_s: number; text: string; created_at: string };
export type StorySession = {
  id: string;
  mode: "audio" | "text";
  status: "draft" | "recorded";
  text_parts: TextPart[];
  audio: { duration_s: number; size: number; deleted_at: string | null } | null;
  transcript: { status: "pending" | "done" | "error"; parts: TranscriptPart[] } | null;
  // emergency_due: i numeri di emergenza vanno ancora mostrati; question_due: manca la risposta alla domanda per tutti
  risk: { detected: boolean; emergency_due: boolean; question_due: boolean };
  review: { parts: ReviewPart[]; confirmed_at: string | null } | null;
  analysis: {
    status: "pending" | "done" | "error";
    themes: string[];
    preferences: { mode: string | null; city: string | null; max_budget_eur: number | null; about_psychologist: string[] } | null;
  } | null;
  choices: Choices | null;
  match: Match | null;
  delete_at: string | null; // Step 12: senza psicologo che accetta, il racconto si cancella in questa data
};

export type Psychologist = {
  id: string;
  name: string;
  gender: "donna" | "uomo";
  themes: string[];
  modes: ("online" | "di persona")[];
  city: string | null;
  fee_eur: number;
  bio: string;
  albo_verified: boolean;
  psychotherapist?: boolean; // controllato sull'Albo; manca nelle proposte salvate prima di dicembre 2026
  demo: boolean;
};
export type MatchProposal = { psychologist: Psychologist; shared_themes: string[]; reasons: string[]; hours_rank?: number | null };
export type RequestStatus = "pending" | "accepted" | "declined" | "expired" | "ended";
export type Match = {
  proposals: MatchProposal[];
  chosen_id: string | null;
  chosen_at: string | null;
  status: RequestStatus | null;
  expires_at: string | null;
  responded_at: string | null;
  ended_at: string | null;
  ended_by: "person" | null;
  tried_ids: string[];
};

/** Si può scegliere un altro psicologo? null = non c'è niente da aspettare. */
export type ChangeOption = { reason: "no_reply" | "unavailable" | "cancelled" | "free"; from: string | null };

export function fmtDay(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

export function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

export type Mode = "online" | "di persona" | "indifferente";
export type Gender = "donna" | "uomo" | "indifferente";
export type Choices = {
  themes: string[];
  mode: Mode;
  city: string | null;
  max_budget_eur: number | null;
  gender: Gender;
  hours: Band[]; // quando può fare gli incontri; vuoto = non l'ha detto
  confirmed_at?: string;
};

export type ReviewPart = { idx: number; start_s: number; original: string; text: string; excluded: boolean };

export type TranscriptPart = { idx: number; start_s: number; end_s: number; text: string };

// Lo schermo di registrazione/scrittura non si fida del parametro "id" nell'indirizzo:
// legge il racconto dal server e porta la persona nel posto giusto.
// Ritorna il racconto solo se è una bozza nella modalità attesa; altrimenti reindirizza e ritorna null.
export function routeForSession(s: StorySession | null, expected: "audio" | "text"): string | null {
  if (!s) return "/story";
  if (s.status === "recorded") return "/story/sent";
  if (s.mode !== expected) return s.mode === "audio" ? "/story/record" : "/story/write";
  return null;
}
