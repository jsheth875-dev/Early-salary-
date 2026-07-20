import { jsonResponse, sendToUsers } from "../_shared/notifications.ts";

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
    const body = await req.json();
    const userIds = Array.isArray(body.user_ids) ? body.user_ids : [body.user_id].filter(Boolean);
    if (!userIds.length) return jsonResponse({ error: "user_id or user_ids is required" }, 400);
    return jsonResponse({ success: true, delivery: await sendToUsers(body.notification, userIds) });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message }, 500);
  }
});
