// src/tools/email.ts
// Email tool definitions for the Thunderbird MCP server.
//
// This file also holds the pure send-mode / threading helpers (buildSendDetails,
// SendEmailMode, ...) which are intentionally free of any Thunderbird dependency
// so they can be unit-tested with bun:test without a running Thunderbird.

import { communicateWithThunderbird } from '../bridge/http.ts';
import type { ToolDefinition } from '../types/bridge.ts';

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

// ============== EMAIL TOOLS ==============

export const emailTools: ToolDefinition[] = [
  {
    name: 'fetch_emails',
    description: 'Fetch all emails from all accounts in Thunderbird',
    parameters: {
      accountId: {
        type: 'string',
        description: 'Optional: specific account ID to fetch from',
        required: false
      },
      folderId: {
        type: 'string',
        description: 'Optional: specific folder ID to fetch from',
        required: false
      },
      limit: {
        type: 'number',
        description: 'Optional: maximum number of emails to fetch',
        required: false
      }
    },
    handler: async (params) => {
      try {
        // Communicates with the Thunderbird extension; throws if it is not connected
        const result = await communicateWithThunderbird({
          action: 'fetchEmails',
          accountId: params.accountId,
          folderId: params.folderId,
          limit: params.limit
        });
        return {
          success: true,
          emails: result.emails || []
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'send_email',
    description: 'Send an email via Thunderbird. Mode "later" (default) places the message into the Outbox for the human to send, "send" sends it immediately, and "draft" saves it as a draft.',
    parameters: {
      to: {
        type: 'string',
        description: 'Recipient email address',
        required: true
      },
      subject: {
        type: 'string',
        description: 'Email subject',
        required: true
      },
      body: {
        type: 'string',
        description: 'Email body content',
        required: true
      },
      cc: {
        type: 'string',
        description: 'Optional: CC recipients',
        required: false
      },
      bcc: {
        type: 'string',
        description: 'Optional: BCC recipients',
        required: false
      },
      mode: {
        type: 'string',
        enum: ['later', 'send', 'draft'],
        default: 'later',
        description: "How to deliver the message: 'later' puts it into the Outbox for the human to send, 'send' sends it immediately, 'draft' saves it as a draft",
        required: false
      },
      inReplyTo: {
        type: 'string',
        description: 'Optional: bracketed Message-ID (e.g. <abc@example.com>) used for the In-Reply-To header',
        required: false
      },
      references: {
        type: 'string',
        description: 'Optional: space-separated Message-IDs for the References header (defaults to inReplyTo)',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const details = buildSendDetails(params);
        const result = await communicateWithThunderbird({
          action: 'sendEmail',
          to: details.to,
          cc: details.cc,
          bcc: details.bcc,
          subject: details.subject,
          body: details.body,
          mode: details.mode,
          inReplyTo: params.inReplyTo,
          references: details.references
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'get_outbox',
    description: 'List the messages currently in the Thunderbird Outbox. Read-only; the messages are only listed, not sent.',
    parameters: {},
    handler: async () => {
      try {
        return await communicateWithThunderbird({
          action: 'listOutbox'
        });
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'delete_email',
    description: 'Delete a specific email from Thunderbird',
    parameters: {
      emailId: {
        type: 'string',
        description: 'ID of the email to delete',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'deleteEmail',
          emailId: params.emailId
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'batch_delete_emails',
    description: 'Delete multiple emails at once',
    parameters: {
      emailIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of email IDs to delete',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'batchDeleteEmails',
          ids: params.emailIds
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'batch_archive_emails',
    description: 'Archive multiple emails at once',
    parameters: {
      emailIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Array of email IDs to archive',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'batchArchiveEmails',
          ids: params.emailIds
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'get_folders',
    description: 'Get all available folders from Thunderbird accounts for email classification',
    parameters: {
      accountId: {
        type: 'string',
        description: 'Optional: specific account ID to get folders from',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'listFolders',
          accountId: params.accountId
        });
        return {
          success: true,
          folders: result.folders || []
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'move_email',
    description: 'Move an email to a specific folder in Thunderbird',
    parameters: {
      emailId: {
        type: 'string',
        description: 'ID of the email to move',
        required: true
      },
      targetFolder: {
        type: 'string',
        description: 'Name or ID of the target folder',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'moveEmail',
          emailId: params.emailId,
          targetFolder: params.targetFolder
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  }
];
