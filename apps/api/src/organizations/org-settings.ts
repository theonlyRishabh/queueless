import { DEFAULT_NOTIFICATION_PREFERENCES, type OrgSettingsDto } from '@queueless/shared';

export const DEFAULT_BRAND_COLOR = '#635BFF';

const DEFAULT_DISPLAY = { showNextCount: 5, audioEnabled: true, theme: 'dark' };

/** Normalise the raw `organizations.settings` JSON into a complete settings object. */
export function readOrgSettings(raw: unknown): OrgSettingsDto {
  const settings = (raw && typeof raw === 'object' ? raw : {}) as Partial<OrgSettingsDto>;
  const notifications: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(DEFAULT_NOTIFICATION_PREFERENCES)) {
    notifications[key] = [...value];
  }
  if (settings.notifications && typeof settings.notifications === 'object') {
    for (const [key, value] of Object.entries(settings.notifications)) {
      if (Array.isArray(value)) notifications[key] = value.filter((v): v is string => typeof v === 'string');
    }
  }
  const display = { ...DEFAULT_DISPLAY, ...(settings.display ?? {}) };
  return {
    brandColor: settings.brandColor || DEFAULT_BRAND_COLOR,
    tagline: settings.tagline ?? '',
    allowGuestJoin: settings.allowGuestJoin ?? true,
    requirePhone: settings.requirePhone ?? true,
    notifications,
    display: {
      showNextCount: display.showNextCount ?? DEFAULT_DISPLAY.showNextCount,
      audioEnabled: display.audioEnabled ?? DEFAULT_DISPLAY.audioEnabled,
      theme: (display.theme ?? DEFAULT_DISPLAY.theme) as 'dark' | 'light',
    },
  };
}

export function mergeOrgSettings(existing: unknown, patch: Partial<OrgSettingsDto>): OrgSettingsDto {
  const base = readOrgSettings(existing);
  return {
    brandColor: patch.brandColor ?? base.brandColor,
    tagline: patch.tagline !== undefined ? patch.tagline : base.tagline,
    allowGuestJoin: patch.allowGuestJoin !== undefined ? patch.allowGuestJoin : base.allowGuestJoin,
    requirePhone: patch.requirePhone !== undefined ? patch.requirePhone : base.requirePhone,
    notifications: { ...base.notifications, ...(patch.notifications ?? {}) },
    display: { ...base.display, ...(patch.display ?? {}) },
  };
}
