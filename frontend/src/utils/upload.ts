// Multipart upload that works in BOTH runtimes. Use this for every file upload.
//
// Why: on a phone the global fetch is `expo/fetch`, which rejects the old RN
// `{ uri, name, type }` part. The web preview accepts that shape, so the bug only
// shows on a device. Never set Content-Type: the runtime adds the multipart boundary.

import { fetch as expoFetch } from "expo/fetch";
import { Platform } from "react-native";

export type LocalFile = {
  uri: string; // asset.uri from expo-audio etc.
  name?: string; // last path segment of uri when omitted
  mimeType?: string;
};

export type UploadOptions = {
  files: Record<string, LocalFile>; // form field name -> file
  fields?: Record<string, string>;
  method?: "POST" | "PUT";
  headers?: Record<string, string>; // auth only; never Content-Type
  signal?: AbortSignal;
};

export function fileNameFor(file: LocalFile): string {
  return file.name || file.uri.split("?")[0].split("/").pop() || "file";
}

// Turn a local file into a part that the current runtime's fetch can serialise.
export async function toFormDataPart(file: LocalFile): Promise<Blob> {
  if (Platform.OS === "web") {
    // blob:/data: URL from the browser; the browser fetch reads it fine.
    const blob = await (await fetch(file.uri)).blob();
    const type = file.mimeType || blob.type;
    return type && type !== blob.type ? new Blob([blob], { type }) : blob;
  }
  // Native: read the local file through expo/fetch (never the RN fetch) and append the Blob.
  const blob = await (await expoFetch(file.uri)).blob();
  return file.mimeType && file.mimeType !== blob.type ? new Blob([blob], { type: file.mimeType }) : blob;
}

export async function uploadForm(url: string, opts: UploadOptions): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(opts.fields ?? {})) form.append(k, v);
  for (const [field, file] of Object.entries(opts.files)) {
    form.append(field, await toFormDataPart(file), fileNameFor(file));
  }
  const init = {
    method: opts.method ?? "POST",
    body: form,
    headers: opts.headers, // the runtime adds the multipart boundary
    signal: opts.signal,
  };
  // Branch the call, not the function reference: the two fetches have different RequestInit types.
  return Platform.OS === "web" ? fetch(url, init) : (expoFetch(url, init) as unknown as Promise<Response>);
}
