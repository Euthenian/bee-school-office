# Regular weekly school closures

`public.school_weekly_closures` stores one row per school. `closed_weekdays` uses ISO
weekday numbers: Monday = 1 through Sunday = 7. No row, or an empty array, means
the school has no configured regular closure days. There is no global default.
The row belongs to the same organization as its school, enforced by a composite
foreign key and school-management RLS policies.

`public.school_closures` remains the source for dated exceptional closures and
their `all`, `group`, or `private` lesson scope. Regular rules never create rows
in that table. Both sources contain local calendar dates or weekday numbers,
not timestamps.

Consumers can call `schoolCalendarDay(date, closedWeekdays, exceptionalClosure)`
from `lib/school-calendar.js`. It returns `kind: "open"`, `"regular"`, or
`"exceptional"`, along with any exceptional scope and
`exceptionalReminderEligible`. A regular rule takes precedence when it falls on
the same date as an exceptional record. The exceptional record stays visible
and editable, but `exceptionalReminderEligible` is `false`. Future reminder
workers should use that eligibility result so regular closures never send
exceptional closure emails.

The manager fetches the weekly row by organization and school and renders the
same weekday rule in each selected year, 2026–2037. Only exceptional closures
are stored as individual dates or shown in the exceptional closure list.
