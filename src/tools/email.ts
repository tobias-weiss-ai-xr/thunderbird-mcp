// src/tools/email.ts
// Pure helpers for email sending / draft modes.
//
// Kept free of any Thunderbird dependency so the mode/references/header mapping
// can be unit-tested with bun:test without a running Thunderbird.

export type SendEmailMode = 'later' | 'send' | 'draft';
export type ApiSendMode = 'sendLater' | 'sendNow' | 'draft';

export interface SendEmailParams {
  to?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject?: string;
  body?: string;
  mode?: SendEmailMode;
  inReplyTo?: string;
  references?: string | string[];
}

export interface SendDetails {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  mode: ApiSendMode;
  references: string[];
  customHeaders: { name: string; value: string }[];
}

const MODE_MAP: Record<SendEmailMode, ApiSendMode> = {
  later: 'sendLater',
  send: 'sendNow',
  draft: 'draft'
};

/**
 * Split a comma-separated recipient string or an existing array into an array
 * of individual addresses.
 */
function toStringArray(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return value.split(/\s*,\s*/).filter(Boolean);
}

/**
 * Split a space-separated reference list or an existing array into individual
 * Message-IDs.
 */
function toStringList(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return value.split(/\s+/).filter(Boolean);
}

/**
 * Build the message details for the extension / Thunderbird API.
 *
 * - mode maps later -> sendLater, send -> sendNow, draft -> draft (default later)
 * - references defaults to [inReplyTo] when no explicit references are given
 * - an In-Reply-To custom header is added only when inReplyTo is provided
 */
export function buildSendDetails(params: SendEmailParams = {}): SendDetails {
  const mode = MODE_MAP[params.mode ?? 'later'] ?? 'sendLater';
  const inReplyTo = params.inReplyTo ? String(params.inReplyTo).trim() : '';
  const references = params.references
    ? toStringList(params.references)
    : inReplyTo
      ? [inReplyTo]
      : [];

  const customHeaders: { name: string; value: string }[] = [];
  if (inReplyTo) {
    customHeaders.push({ name: 'In-Reply-To', value: inReplyTo });
  }

  return {
    to: toStringArray(params.to),
    cc: toStringArray(params.cc),
    bcc: toStringArray(params.bcc),
    subject: params.subject ?? '',
    body: params.body ?? '',
    mode,
    references,
    customHeaders
  };
}
