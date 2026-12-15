// Sul web niente notifiche sul telefono: le novità si vedono aprendo l'app.
export type PushKind = "person" | "psy";
export type PushStatus = "unsupported" | "undetermined" | "denied" | "granted";

export function pushSupported(): boolean {
  return false;
}
export async function pushStatus(): Promise<PushStatus> {
  return "unsupported";
}
export async function enablePush(_kind: PushKind): Promise<PushStatus> {
  return "unsupported";
}
export async function refreshPush(_kind: PushKind): Promise<void> {}
export async function forgetPush(_kind: PushKind): Promise<void> {}
export function useNotificationTaps() {}
