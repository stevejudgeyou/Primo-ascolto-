// La parte di racconto che la persona sta scrivendo e non ha ancora inviato.
// Nel browser sta in sessionStorage: resta se la pagina si ricarica e sparisce quando si chiude la scheda,
// così non rimane sul dispositivo per chi lo usa dopo. Nell'app sta solo in memoria.
// Niente avviso prima di uscire: chi deve chiudere in fretta perché entra qualcuno non va trattenuto.
import { Platform } from "react-native";

const KEY = "story_draft";
let memory: string | null = null;

function read(): string | null {
  if (Platform.OS !== "web") return memory;
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return memory;
  }
}

function write(v: string | null) {
  memory = v;
  if (Platform.OS !== "web") return;
  try {
    if (v === null) window.sessionStorage.removeItem(KEY);
    else window.sessionStorage.setItem(KEY, v);
  } catch {
    // navigazione privata o spazio finito: resta la copia in memoria
  }
}

export function loadDraft(sessionId: string): string {
  const raw = read();
  if (!raw) return "";
  try {
    const d = JSON.parse(raw);
    return d.id === sessionId && typeof d.text === "string" ? d.text : "";
  } catch {
    return "";
  }
}

export function saveDraft(sessionId: string, text: string) {
  write(text.trim() ? JSON.stringify({ id: sessionId, text }) : null);
}

export function clearDraft() {
  write(null);
}
