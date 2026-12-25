import { previewSchoolClosureReminder, runSchoolClosureReminders } from "../../../lib/school-closure-reminder-worker.js";
import { withCoachBriefBrowserCors } from "../../../lib/coach-brief-browser-cors.js";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve((request) => withCoachBriefBrowserCors(request, async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Database configuration is unavailable." }, 503);
  try {
    const body = await request.json();
    if (body?.mode === "preview") {
      const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      return json(await previewSchoolClosureReminder({ supabaseUrl,
        anonKey: Deno.env.get("SUPABASE_ANON_KEY"), serviceRoleKey, userToken: token,
        schoolId: body.school_id }));
    }
    if (body?.mode === "run") {
      const secret = Deno.env.get("SCHOOL_CLOSURE_REMINDER_CRON_SECRET");
      if (!secret) return json({ error: "Cron secret is not configured." }, 503);
      if (request.headers.get("x-school-closure-cron-secret") !== secret) return json({ error: "Unauthorized." }, 401);
      const result = await runSchoolClosureReminders({ supabaseUrl, serviceRoleKey });
      return json(result, result.results.some((row: { error?: string }) => row.error) ? 502 : 200);
    }
    return json({ error: "Unsupported mode." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
}));
