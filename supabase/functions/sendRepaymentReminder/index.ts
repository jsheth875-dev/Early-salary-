import { jsonResponse, sendToUsers, supabaseAdmin } from "../_shared/notifications.ts";

Deno.serve(async (req) => {
  try {
    if (!["POST", "GET"].includes(req.method)) return jsonResponse({ error: "Method not allowed" }, 405);
    const supabase = supabaseAdmin();
    const today = new Date().toISOString().slice(0, 10);
    const { data: installments, error } = await supabase.from("early_salary_repayment_schedule").select("*").eq("due_date", today).neq("status", "paid");
    if (error) throw error;
    const results = [];
    for (const installment of installments || []) {
      const { data: users } = await supabase.from("users").select("id").eq("employee_id", installment.employee_id);
      const userIds = (users || []).map((row) => row.id);
      if (!userIds.length) continue;
      results.push(await sendToUsers({
        title: "Repayment reminder",
        body: `Your early salary repayment of Rs. ${Number(installment.total_amount || installment.amount || 0).toLocaleString("en-IN")} is due today.`,
        category: "early_salary",
        icon: "calendar-clock",
        deep_link: "/early-salary-history",
        priority: "high",
        data: { installment_id: installment.id },
      }, userIds));
    }
    return jsonResponse({ success: true, generated: results.length, results });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message }, 500);
  }
});
