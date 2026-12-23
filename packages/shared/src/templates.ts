import type { CustomerChannel, NotificationEventKey } from './constants';

export interface NotificationPrefs {
  [eventKey: string]: CustomerChannel[];
}

export const DEFAULT_NOTIFICATION_PREFERENCES: Record<NotificationEventKey, CustomerChannel[]> = {
  TOKEN_CREATED: ['WHATSAPP'],
  TURN_APPROACHING: ['WHATSAPP'],
  TURN_CALLED: ['WHATSAPP'],
  QUEUE_PAUSED: [],
  QUEUE_CLOSED: [],
  TOKEN_CANCELLED: [],
};

export interface NotificationTemplateDef {
  key: NotificationEventKey;
  channel: CustomerChannel | 'IN_APP';
  subject?: string;
  body: string;
  providerTemplateName?: string;
}

/** Default templates created for every organization. Variables use {{camelCase}}. */
export const DEFAULT_NOTIFICATION_TEMPLATES: NotificationTemplateDef[] = [
  {
    key: 'TOKEN_CREATED',
    channel: 'WHATSAPP',
    body: 'Hi {{customerName}}, you joined the {{serviceName}} queue at {{branchName}}. Your token is {{tokenNumber}}. Track it live: {{ticketUrl}}',
  },
  {
    key: 'TOKEN_CREATED',
    channel: 'EMAIL',
    subject: 'Your {{organizationName}} token: {{tokenNumber}}',
    body: 'Hi {{customerName}},\n\nYou have joined the {{serviceName}} queue at {{branchName}}.\nToken: {{tokenNumber}}\nPeople ahead: {{peopleAhead}}\nEstimated wait: {{etaRange}}\n\nTrack your token live: {{ticketUrl}}\n\n— {{organizationName}} via QueueLess',
  },
  {
    key: 'TOKEN_CREATED',
    channel: 'SMS',
    body: 'Hi {{customerName}}, your {{serviceName}} token at {{branchName}} is {{tokenNumber}}. Track: {{ticketUrl}}',
  },
  {
    key: 'TURN_APPROACHING',
    channel: 'WHATSAPP',
    body: 'Hi {{customerName}}, you are almost up! Token {{tokenNumber}} for {{serviceName}} at {{branchName}} — only {{peopleAhead}} ahead of you. Please head to the waiting area.',
  },
  {
    key: 'TURN_APPROACHING',
    channel: 'SMS',
    body: 'Hi {{customerName}}, your token {{tokenNumber}} is almost up at {{branchName}}. Please head to the waiting area.',
  },
  {
    key: 'TURN_CALLED',
    channel: 'WHATSAPP',
    body: 'Hi {{customerName}}, it is your turn! Token {{tokenNumber}} — please proceed to {{counterName}} at {{branchName}} for {{serviceName}}.',
  },
  {
    key: 'TURN_CALLED',
    channel: 'EMAIL',
    subject: 'It is your turn — token {{tokenNumber}}',
    body: 'Hi {{customerName}},\n\nToken {{tokenNumber}} has been called. Please proceed to {{counterName}} at {{branchName}}.\n\n— {{organizationName}} via QueueLess',
  },
  {
    key: 'TURN_CALLED',
    channel: 'SMS',
    body: 'Hi {{customerName}}, it is your turn! Token {{tokenNumber}} — proceed to {{counterName}} at {{branchName}}.',
  },
  {
    key: 'QUEUE_PAUSED',
    channel: 'WHATSAPP',
    body: 'Hi {{customerName}}, the {{serviceName}} queue at {{branchName}} is temporarily paused. Your token {{tokenNumber}} stays in place — we will notify you when service resumes.',
  },
  {
    key: 'QUEUE_CLOSED',
    channel: 'WHATSAPP',
    body: 'Hi {{customerName}}, the {{serviceName}} queue at {{branchName}} is now closed for today. Your token {{tokenNumber}} could not be served. Please contact the front desk for help.',
  },
  {
    key: 'TOKEN_CANCELLED',
    channel: 'EMAIL',
    subject: 'Your token {{tokenNumber}} was cancelled',
    body: 'Hi {{customerName}},\n\nYour token {{tokenNumber}} for {{serviceName}} at {{branchName}} has been cancelled.\n\n— {{organizationName}} via QueueLess',
  },
];

export function renderTemplate(template: string, vars: Record<string, string | number | null | undefined>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => {
    const value = vars[key];
    return value === null || value === undefined ? '' : String(value);
  });
}
