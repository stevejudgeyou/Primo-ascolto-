// Notifiche sul telefono (servizio gratuito di Expo).
// Il server manda solo avvisi generici: mai il testo del racconto o dei messaggi.
// Nel simulatore non si attivano; sul web c'è notifications.web.ts che non fa nulla.
// In entrambi i casi le novità si vedono aprendo l'app.
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

import { api } from "@/src/api";
import { storage } from "@/src/utils/storage";

export type PushKind = "person" | "psy";
export type PushStatus = "unsupported" | "undetermined" | "denied" | "granted";

const TOKEN_KEY = "push_token";

// Codice del progetto su expo.dev (gratuito): serve a Expo per sapere a quale app mandare l'avviso
function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

export function pushSupported(): boolean {
  return Device.isDevice && !!projectId();
}

// Con l'app aperta l'avviso compare lo stesso, senza suono
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

function path(kind: PushKind): string {
  return kind === "psy" ? "/psy/me/push-token" : "/persons/me/push-token";
}

export async function pushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return "unsupported";
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return "granted";
  return p.canAskAgain ? "undetermined" : "denied";
}

async function register(kind: PushKind): Promise<boolean> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Avvisi",
      importance: AndroidImportance.HIGH,
      // Sullo schermo bloccato si vede solo "Primo Ascolto", non il testo dell'avviso
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  await api(path(kind), { method: "PUT", auth: kind === "psy" ? "psy" : true, body: { token } });
  await storage.setItem(TOKEN_KEY, token);
  return true;
}

/** Chiede il permesso (solo dopo il tocco su "Attiva gli avvisi") e collega il telefono all'account. */
export async function enablePush(kind: PushKind): Promise<PushStatus> {
  if (!pushSupported()) return "unsupported";
  const p = await Notifications.requestPermissionsAsync();
  if (!p.granted) return p.canAskAgain ? "undetermined" : "denied";
  await register(kind);
  return "granted";
}

/** Se il permesso c'è già, ricollega il telefono (il codice può cambiare, o si è cambiato account). */
export async function refreshPush(kind: PushKind): Promise<void> {
  try {
    if ((await pushStatus()) === "granted") await register(kind);
  } catch {
    // un avviso in meno non deve bloccare l'app
  }
}

/** All'uscita dall'account: questo telefono non riceve più avvisi per quell'account. */
export async function forgetPush(kind: PushKind): Promise<void> {
  try {
    const token = await storage.getItem<string>(TOKEN_KEY, "");
    if (token) await api(`${path(kind)}/remove`, { method: "POST", auth: kind === "psy" ? "psy" : true, body: { token } });
  } catch {
    // il server lo toglie comunque quando l'account viene cancellato o il telefono cambia account
  }
}

/** Toccando un avviso si apre la schermata giusta (richieste o chat). */
export function useNotificationTaps() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const url = last?.notification.request.content.data?.url;
    if (typeof url === "string" && url.startsWith("/")) router.push(url as any);
  }, [last]);
}
