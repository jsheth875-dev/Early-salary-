import { jsonResponse, supabaseAdmin } from "../_shared/notifications.ts";

Deno.serve(async (req) => {
  try {
    if (!["POST", "GET"].includes(req.method)) return jsonResponse({ error: "Method not allowed" }, 405);
    const supabase = supabaseAdmin();
    const cutoff = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase.from("notification_tokens").delete().lt("last_seen", cutoff).select("id");
    if (error) throw error;
    return jsonResponse({ success: true, deleted: data?.length || 0 });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message }, 500);
  }
});
