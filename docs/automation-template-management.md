# Automation and template management

`/automations/` is the configuration page for email automations and the status
page for technical system services. School Closure Reminder remains scoped to a
school. Monthly Calendar Reminder remains scoped to an organization. The
Communication Center owns template content, manual sending, and history.

## Assignment and usage

- School Closure Reminder keeps using `school_closure_reminder_settings.template_key`.
  Eligible templates are active school closure emails with exactly
  `{{closure_dates_jp}}` as their variable. The closure worker uses the saved key
  for both preview and queue creation.
- Monthly Calendar Reminder now saves its selected key in the existing
  `monthly_calendar_reminder_settings.template_key` column. Eligible templates
  are calendar update emails whose variables can be resolved for an active
  student. Enabling requires an active template with an actual calendar URL.
  Both its preview and existing batch queue use the saved key.
- A missing settings row has a disabled effective default assignment. The
  Templates page displays that link, plus every persisted assignment, including
  disabled ones. The Usage filter also includes supported manual and automatic
  sending paths. System and Custom remain separate classifications.
- Unsaved settings are marked, and recipient preview waits for Save settings so
  it always reflects the effective server configuration. The enable switch is
  separate from the actual Cron state.

## Migration

Apply `supabase/migrations/20261226001000_automation_template_management.sql`
after `20261225001000_school_closure_reminder_automation.sql`. It adds no Cron
job, does not enable any automation, and changes no template or settings rows.
It adds the five-argument monthly save RPC while retaining the four-argument
RPC for existing clients. The new RPC validates and locks the chosen template
before storing it. Template edit guards protect current assignments. The
monthly status and dispatcher guard identify messages by communication type,
so changing the template key does not hide delivery history or let disabled
messages dispatch. Partial indexes cover monthly history across template keys.
The Cron overview includes the existing school closure job.

## Local checks

Run `npm test`, `npm run lint`, `npm run build`, and `git diff --check`.
Against an isolated local database with a review administrator, active student,
and both existing reminder tables, run:

```sh
psql -v ON_ERROR_STOP=1 -f tests/automation-template-management.integration.sql
```

The integration script creates temporary templates and settings inside a
transaction, checks preview, assignment, compatibility, and permissions, then
rolls back. It never queues or sends an email.
