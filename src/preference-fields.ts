import type { Space } from './space.ts';

export type Reminder = {
  id: number;
  kind: 'study' | 'goals';
  space: Space;
  time: string;
  weekdays: number[];
  enabled: boolean;
  urgent: boolean;
};

export type PreferencesState = {
  reminders: Reminder[];
  alarm_seconds: number;
  autostart: boolean;
  tray: boolean;
  startup: 'window' | 'tray';
};

export type PreferenceSection = 'reminders' | 'alarm' | 'startup';

export function withSection(
  base: PreferencesState,
  source: PreferencesState,
  section: PreferenceSection,
): PreferencesState {
  switch (section) {
    case 'reminders':
      return { ...base, reminders: source.reminders };
    case 'alarm':
      return { ...base, alarm_seconds: source.alarm_seconds };
    case 'startup':
      return { ...base, autostart: source.autostart, tray: source.tray, startup: source.startup };
  }
}
