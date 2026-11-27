"use client";

// Subscribing this browser to push, shared by Settings and the one-time reminder card.

export function labelForDevice(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : "this device";
  return `${browser} on ${os}`;
}

/**
 * VAPID keys arrive base64url; PushManager wants raw bytes.
 *
 * Typed as ArrayBuffer rather than Uint8Array because the DOM types insist on
 * a buffer backed by ArrayBuffer specifically, and a plain Uint8Array is
 * declared over ArrayBufferLike (which includes SharedArrayBuffer).
 */
function urlBase64ToBuffer(base64: string): ArrayBuffer {
  const padded = base64.padEnd(
    base64.length + ((4 - (base64.length % 4)) % 4),
    "=",
  );
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

/** Subscribes this browser to push and registers it; false when the server has no push key. Throws if registering fails. */
export async function subscribePush(pushPublicKey: string): Promise<boolean> {
  if (!pushPublicKey) return false;
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    // Required by every browser: a push must always be visible to the user.
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToBuffer(pushPublicKey),
  });
  const res = await fetch("/api/notifications/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...sub.toJSON(), label: labelForDevice() }),
  });
  if (!res.ok) throw new Error("register failed");
  return true;
}
