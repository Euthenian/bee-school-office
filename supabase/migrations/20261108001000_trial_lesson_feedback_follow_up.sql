-- Keep post-trial observations separate from the original booking request and notes.
-- Follow-up dates are staff notes only; no reminders or emails are created here.
alter table public.trial_lessons
  add column if not exists trial_feedback text,
  add column if not exists follow_up_notes text,
  add column if not exists manual_follow_up_date date;

comment on column public.trial_lessons.trial_feedback is 'Internal observations after the trial lesson.';
comment on column public.trial_lessons.follow_up_notes is 'Staff follow-up notes; separate from booking notes and automated no-show follow-up.';
comment on column public.trial_lessons.manual_follow_up_date is 'Staff-selected follow-up date; does not schedule a reminder.';
