import webPush from "web-push";

export type WebSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export function validSubscription(input: unknown): input is WebSubscription {
  if (!input || typeof input !== "object") return false;
  const value = input as WebSubscription;
  try {
    const url = new URL(value.endpoint);
    const allowed = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);
    return url.href.length <= 2048 && url.protocol === "https:" && !url.port && !url.username && !url.password &&
      (allowed.has(url.hostname) || url.hostname.endsWith(".notify.windows.com") || url.hostname.endsWith(".push.apple.com")) &&
      typeof value.keys?.p256dh === "string" && typeof value.keys?.auth === "string" &&
      /^[\w-]{87}$/.test(value.keys.p256dh) && /^[\w-]{22}$/.test(value.keys.auth);
  } catch { return false; }
}
export function pushReady() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}
export function emailReady() {
  return Boolean(process.env.RESEND_API_KEY && process.env.ALERT_FROM_EMAIL && process.env.BEELINE_PUBLIC_URL);
}
export async function sendPush(sub: WebSubscription, title: string, body: string, id: number, url = "/app") {
  await webPush.sendNotification(sub, JSON.stringify({ title, body, id, url }), {
    TTL: 300, timeout: 8000, topic: "beeline-" + id,
    vapidDetails: {
      subject: process.env.VAPID_SUBJECT || "https://usebeeline.xyz",
      publicKey: process.env.VAPID_PUBLIC_KEY!,
      privateKey: process.env.VAPID_PRIVATE_KEY!,
    },
  });
}
export async function sendEmail(to: string, subject: string, body: string, id: string) {
  if (!emailReady()) throw new Error("Email delivery is unavailable");
  const reply = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": id },
    body: JSON.stringify({ from: process.env.ALERT_FROM_EMAIL, to: [to], subject, text: body }),
    signal: AbortSignal.timeout(8000),
  });
  if (!reply.ok) throw new Error("Email delivery failed");
}
