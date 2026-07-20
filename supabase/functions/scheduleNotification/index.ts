import { jsonResponse, supabaseAdmin } from "../_shared/notifications.ts";

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
    const body = await req.json();
    if (!body.title || !body.body || !body.category || !body.scheduled_time) {
      return jsonResponse({ error: "title, body, category and scheduled_time are required" }, 400);
    }
    const supabase = supabaseAdmin();
    const { data, error } = await supabase.from("notifications").insert({
      id: crypto.randomUUID(),
      title: body.title,
      body: body.body,
      category: body.category,
      image: body.image || "",
      icon: body.icon || "",
      deep_link: body.deep_link || "",
      priority: body.priority || "normal",
      status: "scheduled",
      scheduled_time: body.scheduled_time,
      created_by: body.created_by || "edge-function",
      target_type: body.target_type || "users",
      target_user_ids: body.target_user_ids || [],
      target_employer_id: body.employer_id || "",
      target_employee_id: body.employee_id || "",
      data: body.data || {},
    }).select("*").single();
    if (error) throw error;
    return jsonResponse({ success: true, notification: data });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message }, 500);
  }
});
