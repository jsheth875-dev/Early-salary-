import { jsonResponse, sendToUsers, supabaseAdmin } from "../_shared/notifications.ts";

Deno.serve(async (req) => {
  try {
    if (!["POST", "GET"].includes(req.method)) return jsonResponse({ error: "Method not allowed" }, 405);
    const supabase = supabaseAdmin();
    const today = new Date();
    const { data: policies, error } = await supabase.from("insurance_policies").select("*");
    if (error) throw error;
    const labels: Record<number, string> = {
      30: "Premium due in 30 days",
      15: "Premium due in 15 days",
      7: "Premium due in 7 days",
      1: "Premium due tomorrow",
      0: "Premium due today",
      [-1]: "Premium overdue",
    };
    const results = [];
    for (const policy of policies || []) {
      const rawDate = policy.renewal_date || policy.expiry_date;
      if (!rawDate) continue;
      const dueDate = new Date(String(rawDate).slice(0, 10));
      const days = Math.round((Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86400000);
      const title = labels[days];
      if (!title) continue;
      const dedupeKey = `insurance:${policy.id}:${title}:${today.toISOString().slice(0, 10)}`;
      const { data: existing } = await supabase.from("notifications").select("id").eq("dedupe_key", dedupeKey).maybeSingle();
      if (existing) continue;
      const { data: users } = await supabase.from("users").select("id").eq("employee_id", policy.employee_id);
      const userIds = (users || []).map((row) => row.id);
      if (!userIds.length) continue;
      const delivery = await sendToUsers({
        title,
        body: `${policy.provider_name || "Policy"} reminder for ${policy.policy_number || "your saved policy"}.`,
        category: "insurance_management",
        icon: "shield-checkmark",
        deep_link: `/my-insurance?policy_id=${policy.id}`,
        priority: days <= 1 ? "high" : "normal",
        data: { policy_id: policy.id, dedupe_key: dedupeKey },
      }, userIds);
      await supabase.from("notifications").update({ dedupe_key: dedupeKey }).eq("id", delivery.notification_id);
      results.push(delivery);
    }
    return jsonResponse({ success: true, generated: results.length, results });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message }, 500);
  }
});
