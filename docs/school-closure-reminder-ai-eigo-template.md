# School Closure Reminder template update

The School Closure Reminder retains its existing `school_closure_reminder` key,
Japanese subject, `school_closures_holidays` category, `closure_dates_jp`
variable, and school automation assignments. The new SQL file updates only the
body of that existing row. The URL is stored as plain text; the updated
`communications-dispatch` Edge Function makes it a clickable HTML link while
retaining the same URL in the plain-text part of the email.

## Production procedure after approval

1. Verify the intended Supabase production project in the dashboard. Record the
   template `id`, `template_key`, `subject_template`, `category`, `channel`,
   `is_system`, `variable_keys`, and body, plus the current
   `school_closure_reminder_settings` assignments. Confirm exactly one row has
   `template_key = 'school_closure_reminder'` and that its subject, category,
   channel, and variables match the predicates in the new SQL file.
2. Deploy the reviewed `communications-dispatch` Edge Function to that project
   using the existing production function deployment process. This is required
   for the HTML link in received email. Preserve its existing Resend secrets and
   Cron configuration. Deploy the reviewed frontend build through the existing
   static export process when the clickable recipient preview is approved.
3. In that project's Supabase SQL Editor, execute the complete contents of
   `supabase/migrations/20261226002000_school_closure_reminder_ai_eigo_link.sql`.
   It updates the existing template and fails unless exactly one expected row
   matches. Do not rerun an older migration or create another template. Do not
   use `supabase db push --include-all` while production migration history is out
   of sync. Record the manually applied file and timestamp in the deployment log.
4. Run the read-only verification query below. Confirm the saved `id` and all
   metadata and assignments are unchanged, the new body contains the dashboard
   URL once, and `{{closure_dates_jp}}` remains present. In Automations, use
   **Preview Recipients** for a school with an eligible exceptional closure.
   Check the personalized Japanese dates and clickable dashboard URL. Preview
   creates no queue entry and sends no email.

```sql
select id, template_key, subject_template, category, channel, is_system,
  variable_keys, body_template,
  (body_template like '%{{closure_dates_jp}}%') as has_date_variable,
  (body_template like '%https://ai-eigo.com/dashboard%') as has_dashboard_url
from public.communication_templates
where template_key = 'school_closure_reminder';

select school_id, organization_id, template_key, enabled
from public.school_closure_reminder_settings
order by organization_id, school_id;
```

Applying the file through SQL Editor does not necessarily add a row to
`supabase_migrations.schema_migrations`. Reconcile migration history separately
only after auditing the production baseline.
