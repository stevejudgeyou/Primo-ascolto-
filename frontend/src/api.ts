import { clearDraft } from "@/src/story-draft";
import { storage } from "@/src/utils/storage";

// Vuoto = stesso indirizzo dell'app web (versione di prova online, servita dal server stesso)
const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL ?? ""}/api`;
export const API_BASE = BASE;
export const PERSON_TOKEN_KEY = "person_token";

export async function getPersonToken(): Promise<string | null> {
  return storage.secureGet(PERSON_TOKEN_KEY, null);
}

export async function setPersonToken(token: string | null) {
  if (token === null) {
    clearDraft();
    await storage.secureRemove(PERSON_TOKEN_KEY);
  }
  else await storage.secureSet(PERSON_TOKEN_KEY, token);
}

// Step 8: lo psicologo ha un accesso separato da quello della persona
export const PSY_TOKEN_KEY = "psy_token";

export async function getPsyToken(): Promise<string | null> {
  return storage.secureGet(PSY_TOKEN_KEY, null);
}

export async function setPsyToken(token: string | null) {
  if (token === null) await storage.secureRemove(PSY_TOKEN_KEY);
  else await storage.secureSet(PSY_TOKEN_KEY, token);
}

// Step 11: accesso al pannello di Stefano
export const ADMIN_TOKEN_KEY = "admin_token";

export async function getAdminToken(): Promise<string | null> {
  return storage.secureGet(ADMIN_TOKEN_KEY, null);
}

export async function setAdminToken(token: string | null) {
  if (token === null) await storage.secureRemove(ADMIN_TOKEN_KEY);
  else await storage.secureSet(ADMIN_TOKEN_KEY, token);
}

// L'attivazione del secondo codice a metà: se il browser ricarica la pagina mentre si apre l'app dei codici, si riprende da lì
export const ADMIN_SETUP_KEY = "admin_setup";

export async function getAdminSetup(): Promise<string | null> {
  return storage.secureGet(ADMIN_SETUP_KEY, null);
}

export async function setAdminSetup(ticket: string | null) {
  if (ticket === null) await storage.secureRemove(ADMIN_SETUP_KEY);
  else await storage.secureSet(ADMIN_SETUP_KEY, ticket);
}

/** Il telefono non raggiunge il server: rete assente o server fermo. Il messaggio del browser sarebbe in inglese. */
export const OFFLINE = "Non riusciamo a collegarci. Controlla la connessione e riprova.";

/** Per chi si aggiorna da solo: quando la rete torna, l'avviso se ne va. Gli altri errori restano. */
export const clearOffline = (message: string) => (message === OFFLINE ? "" : message);

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean | "psy" | "admin" } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.auth) {
    const token =
      options.auth === "psy" ? await getPsyToken() : options.auth === "admin" ? await getAdminToken() : await getPersonToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  }).catch(() => {
    throw new ApiError(OFFLINE, 0);
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.detail === "string" ? data.detail : res.status === 422 ? "Controlla i campi inseriti." : "Qualcosa non ha funzionato. Riprova.";
    throw new ApiError(msg, res.status);
  }
  return data as T;
}
