import type { HomeOverview, Occurrence } from './api.ts';

const isReminder = (item: Occurrence) => item.schedule.kind === 'REMINDER';

/** The Reminders of a Workspace overview, by section (kept apart for tests). */
export function remindersView(home: Pick<HomeOverview, 'overdue' | 'today' | 'upcoming' | 'recentlyDone'>) {
  return {
    overdue: home.overdue.filter(isReminder),
    today: home.today.filter(isReminder),
    upcoming: home.upcoming.filter(isReminder),
    done: home.recentlyDone.filter(isReminder),
  };
}
