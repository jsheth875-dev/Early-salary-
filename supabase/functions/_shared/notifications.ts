import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type NotificationPayload = {
  title: string;
  body: string;
  category: string;
  image?: string;
  icon?: string;
  deep_link?: string;
  priority?: "low" | "normal" | "high" | "critical";
  data?: Record<string, unknown>;
};

const categories = new Set([
  "authentication",
  "profile",
  "early_salary",
  "insurance_management",
  "credit_score",
  "loans",
  "employee_wellness",
  "documents",
  "wallet",
  "payments",
  "offers",
  "system",
]);

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

export const supabaseAdmin = () => {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) throw new Error("Supabase service credentials are not configured");
  return createClient(url, key);
};

const validatePayload = (payload: NotificationPayload) => {
  if (!payload.title?.trim() || !payload.body?.trim()) throw new Error("title and body are required");
  if (!categories.has(payload.category)) throw new Error("invalid notification category");
};

const getAccessToken = async () => {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") ||
    atob(Deno.env.get("FIREBASE_SERVICE_ACCOUNT_BASE64") || "");
  if (!raw) throw new Error("Firebase service account is not configured");
  const account = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3500,
  };
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const unsigned = `${encode(header)}.${encode(claim)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const signed = `${unsigned}.${btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signed }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error_description || body.error || "Firebase OAuth failed");
  return body.access_token as string;
};

const pemToArrayBuffer = (pem: string) => {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
};

export const sendFcm = async (token: string, notification: NotificationPayload, data: Record<string, unknown>) => {
  const projectId = Deno.env.get("FIREBASE_PROJECT_ID") || "";
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not configured");
  const accessToken = await getAccessToken();
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: notification.title, body: notification.body, ...(notification.image ? { image: notification.image } : {}) },
        data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value ?? "")])),
        android: { priority: notification.priority === "high" || notification.priority === "critical" ? "HIGH" : "NORMAL", notification: { channel_id: "advance_money_default" } },
        apns: { payload: { aps: { sound: "default" } } },
      },
    }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};

export const createNotification = async (payload: NotificationPayload, createdBy = "edge-function") => {
  validatePayload(payload);
  const supabase = supabaseAdmin();
  const id = crypto.randomUUID();
  const { data, error } = await supabase.from("notifications").insert({
    id,
    title: payload.title.trim(),
    body: payload.body.trim(),
    category: payload.category,
    image: payload.image || "",
    icon: payload.icon || "",
    deep_link: payload.deep_link || "",
    priority: payload.priority || "normal",
    status: "sending",
    created_by: createdBy,
    data: payload.data || {},
  }).select("*").single();
  if (error) throw error;
  return data;
};

export const sendToUsers = async (payload: NotificationPayload, userIds: string[]) => {
  const supabase = supabaseAdmin();
  const notification = await createNotification(payload);
  const { data: tokens, error } = await supabase.from("notification_tokens").select("*").in("user_id", userIds);
  if (error) throw error;
  let sent = 0;
  let failed = 0;
  for (const userId of userIds) {
    const userTokens = (tokens || []).filter((row) => row.user_id === userId);
    const logId = crypto.randomUUID();
    const responses = [];
    for (const row of userTokens) responses.push(await sendFcm(row.fcm_token, payload, { notification_id: notification.id, log_id: logId, ...(payload.data || {}) }));
    const hasFailure = responses.some((item) => !item.ok);
    await supabase.from("notification_logs").insert({
      id: logId,
      notification_id: notification.id,
      user_id: userId,
      status: hasFailure ? "failed" : "sent",
      provider_response: { responses },
      error: hasFailure ? "FCM send failed" : "",
      sent_at: new Date().toISOString(),
    });
    hasFailure ? failed += 1 : sent += 1;
  }
  await supabase.from("notifications").update({ status: failed && !sent ? "failed" : "sent" }).eq("id", notification.id);
  return { notification_id: notification.id, sent, failed, total: userIds.length };
};
