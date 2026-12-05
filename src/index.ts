// src/index.ts
// Thunderbird MCP Server - FastMCP implementation

import { FastMCP } from 'fastmcp';
import { serve } from 'bun';
import { buildSendDetails } from './tools/email.ts';

// Initialize FastMCP server
const server = new FastMCP({
  name: 'thunderbird-mcp',
  version: '1.0.0'
});

// Communication state
let thunderbirdConnected = false;
let messageQueue: Map<string, any> = new Map();
let pendingRequests: Map<string, (response: any) => void> = new Map();
const MCP_SERVER_PORT = 8642;

/**
 * Error message used whenever a tool is called without a connected extension.
 * Exported so tests and callers can match on the exact wording.
 */
export const NOT_CONNECTED_ERROR = 'Thunderbird extension not connected';

// Tool registry
//
// Every tool is registered both with FastMCP and in this local registry so the
// handlers can be invoked directly (e.g. from tests) without spinning up the
// MCP protocol layer.
export interface ToolDefinition {
  name: string;
  description: string;
  parameters?: Record<string, any>;
  handler: (params?: any) => Promise<any>;
}

const tools: ToolDefinition[] = [];

function addTool(tool: ToolDefinition): void {
  tools.push(tool);
  server.addTool(tool as any);
}

/**
 * Look up a registered tool by name (mainly useful for tests).
 */
export function getTool(name: string): ToolDefinition | undefined {
  return tools.find((tool) => tool.name === name);
}

/**
 * All registered tools, ordered by registration.
 */
export function getTools(): ToolDefinition[] {
  return [...tools];
}

// ============== EMAIL TOOLS ==============

// Fetch emails from Thunderbird
addTool({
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
});

// Send an email - supports later (Outbox), send (immediate), and draft (save) modes
addTool({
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
});

// List messages in the Thunderbird Outbox (read-only)
addTool({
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
});

// Delete a single email
addTool({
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
});

// Batch delete emails
addTool({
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
});

// Batch archive emails
addTool({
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
});

// ============== CALENDAR TOOLS ==============

// Fetch calendar events
addTool({
  name: 'fetch_events',
  description: 'Fetch calendar events from Thunderbird',
  parameters: {
    calendarId: {
      type: 'string',
      description: 'Optional: specific calendar ID to fetch from',
      required: false
    },
    startDate: {
      type: 'string',
      description: 'Optional: start date filter (ISO format)',
      required: false
    },
    endDate: {
      type: 'string',
      description: 'Optional: end date filter (ISO format)',
      required: false
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'fetchEvents',
        ...params
      });
      return {
        success: true,
        events: result.events || []
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Create a calendar event
addTool({
  name: 'create_event',
  description: 'Create a new calendar event',
  parameters: {
    title: {
      type: 'string',
      description: 'Event title',
      required: true
    },
    start: {
      type: 'string',
      description: 'Event start time (ISO format)',
      required: true
    },
    end: {
      type: 'string',
      description: 'Event end time (ISO format)',
      required: true
    },
    location: {
      type: 'string',
      description: 'Optional: event location',
      required: false
    },
    description: {
      type: 'string',
      description: 'Optional: event description',
      required: false
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'createEvent',
        ...params
      });
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Delete a calendar event
addTool({
  name: 'delete_event',
  description: 'Delete a calendar event',
  parameters: {
    eventId: {
      type: 'string',
      description: 'ID of the event to delete',
      required: true
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'deleteEvent',
        eventId: params.eventId
      });
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// ============== CONTACT TOOLS ==============

// Fetch contacts
addTool({
  name: 'fetch_contacts',
  description: 'Fetch contacts from Thunderbird',
  parameters: {
    addressBookId: {
      type: 'string',
      description: 'Optional: specific address book ID',
      required: false
    },
    search: {
      type: 'string',
      description: 'Optional: search term to filter contacts',
      required: false
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'fetchContacts',
        ...params
      });
      return {
        success: true,
        contacts: result.contacts || []
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Create a contact
addTool({
  name: 'create_contact',
  description: 'Create a new contact',
  parameters: {
    name: {
      type: 'string',
      description: 'Contact name',
      required: true
    },
    email: {
      type: 'string',
      description: 'Contact email address',
      required: true
    },
    phone: {
      type: 'string',
      description: 'Optional: contact phone number',
      required: false
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'createContact',
        ...params
      });
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Delete a contact
addTool({
  name: 'delete_contact',
  description: 'Delete a contact',
  parameters: {
    contactId: {
      type: 'string',
      description: 'ID of the contact to delete',
      required: true
    }
  },
  handler: async (params) => {
    try {
      const result = await communicateWithThunderbird({
        action: 'deleteContact',
        contactId: params.contactId
      });
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// ============== AUTOMATION RULES TOOLS ==============

// List automation rules
addTool({
  name: 'list_automation_rules',
  description: 'List all email automation rules',
  parameters: {},
  handler: async () => {
    try {
      const { loadRulesExported } = await import('./utils/rulesEngine.js');
      const rules = loadRulesExported();
      return {
        success: true,
        rules
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Create/update an automation rule
addTool({
  name: 'upsert_automation_rule',
  description: 'Create or update an email automation rule',
  parameters: {
    rule: {
      type: 'object',
      description: 'Rule object with id, condition, and action',
      required: true
    }
  },
  handler: async (params) => {
    try {
      const { upsertRule } = await import('./utils/rulesEngine.js');
      const result = upsertRule(params.rule);
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Delete an automation rule
addTool({
  name: 'delete_automation_rule',
  description: 'Delete an email automation rule',
  parameters: {
    ruleId: {
      type: 'string',
      description: 'ID of the rule to delete',
      required: true
    }
  },
  handler: async (params) => {
    try {
      const { deleteRule } = await import('./utils/rulesEngine.js');
      const result = deleteRule(params.ruleId);
      return result;
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Analyze an email and extract key information
addTool({
  name: 'analyze_email',
  description: 'Analyze email content to extract key information, sentiment, and summary',
  parameters: {
    emailId: {
      type: 'string',
      description: 'ID of the email to analyze',
      required: true
    },
    options: {
      type: 'object',
      description: 'Analysis options',
      properties: {
        includeSentiment: {
          type: 'boolean',
          description: 'Include sentiment analysis'
        },
        extractEntities: {
          type: 'boolean',
          description: 'Extract people, dates, and entities'
        },
        generateSummary: {
          type: 'boolean',
          description: 'Generate a brief summary'
        }
      }
    }
  },
  handler: async (params) => {
    try {
      // First try to get email content from Thunderbird
      const emailContent = await communicateWithThunderbird({
        action: 'fetchEmail',
        emailId: params.emailId
      });

      if (!emailContent.success) {
        return {
          success: false,
          error: 'Failed to fetch email content'
        };
      }

      // Use real AI service for analysis
      const { analyzeEmail } = await import('./utils/aiService.ts');
      const analysis = await analyzeEmail(
        params.emailId,
        emailContent.data,
        params.options || {}
      );

      return {
        success: true,
        analysis
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Auto-categorize emails based on content
addTool({
  name: 'categorize_emails',
  description: 'Automatically categorize emails into labels (urgent, work, personal, newsletters, etc.)',
  parameters: {
    emailIds: {
      type: 'array',
      items: { type: 'string' },
      description: 'Array of email IDs to categorize',
      required: true
    },
    categories: {
      type: 'array',
      items: { type: 'string' },
      description: 'Optional: specific categories to use (default: auto-detect)',
      required: false
    }
  },
  handler: async (params) => {
    try {
      // Import AI service for categorization
      const { categorizeEmail } = await import('./utils/aiService.ts');
      const categorizedEmails = [];

      for (const emailId of params.emailIds) {
        // First fetch email content
        const emailContent = await communicateWithThunderbird({
          action: 'fetchEmail',
          emailId
        });

        if (emailContent.success) {
          // Use real AI service for categorization
          const categorization = await categorizeEmail(
            emailId,
            emailContent.data,
            params.categories
          );
          categorizedEmails.push(categorization);
        }
      }

      return {
        success: true,
        categorizedEmails
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Generate a draft reply to an email
addTool({
  name: 'generate_draft_reply',
  description: 'Generate a draft reply to an email based on its content and context',
  parameters: {
    emailId: {
      type: 'string',
      description: 'ID of the email to reply to',
      required: true
    },
    tone: {
      type: 'string',
      description: 'Tone for the reply (professional, casual, formal, friendly)',
      enum: ['professional', 'casual', 'formal', 'friendly'],
      required: false
    },
    includeQuotes: {
      type: 'boolean',
      description: 'Include quoted text from the original email',
      required: false
    },
    instructions: {
      type: 'string',
      description: 'Optional: specific instructions for the draft',
      required: false
    }
  },
  handler: async (params) => {
    try {
      // First fetch email content
      const emailContent = await communicateWithThunderbird({
        action: 'fetchEmail',
        emailId: params.emailId
      });

      if (!emailContent.success) {
        return {
          success: false,
          error: 'Failed to fetch email content'
        };
      }

      // Use real AI service for draft generation
      const { generateDraftReply } = await import('./utils/aiService.ts');
      const draft = await generateDraftReply(
        params.emailId,
        emailContent.data,
        {
          tone: params.tone,
          includeQuotes: params.includeQuotes,
          instructions: params.instructions
        }
      );

      return {
        success: true,
        draft
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// ============== AI-POWERED EMAIL SORTING TOOLS ==============

// Get all folders for classification
addTool({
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
});

// Classify a single email to suggest target folder
addTool({
  name: 'classify_email',
  description: 'Use AI to classify an email and suggest the best target folder. Returns suggested folder, confidence score, and reasoning.',
  parameters: {
    emailId: {
      type: 'string',
      description: 'ID of the email to classify',
      required: true
    },
    availableFolders: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of available folder names to choose from. If not provided, will fetch all folders.',
      required: false
    }
  },
  handler: async (params) => {
    try {
      // Fetch email content
      const emailContent = await communicateWithThunderbird({
        action: 'fetchEmail',
        emailId: params.emailId
      });

      if (!emailContent.success) {
        return {
          success: false,
          error: 'Failed to fetch email content'
        };
      }

      // Get available folders if not provided
      let folders = params.availableFolders;
      if (!folders || folders.length === 0) {
        const foldersResult = await communicateWithThunderbird({
          action: 'listFolders'
        });
        folders = foldersResult.folders?.map((f: any) => f.name) || ['Inbox'];
      }

      // Use AI service for classification
      const { classifyEmailToFolder } = await import('./utils/aiService.ts');
      const classification = await classifyEmailToFolder(
        params.emailId,
        emailContent.data,
        folders
      );

      return {
        success: true,
        classification
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Auto-sort inbox - classify and optionally move emails
addTool({
  name: 'auto_sort_inbox',
  description: 'Automatically classify and sort emails in the inbox. Can operate in preview mode (suggestions only) or execute mode (actually move emails).',
  parameters: {
    accountId: {
      type: 'string',
      description: 'Optional: specific account ID to sort',
      required: false
    },
    maxEmails: {
      type: 'number',
      description: 'Maximum number of emails to process (default: 50)',
      required: false
    },
    minConfidence: {
      type: 'number',
      description: 'Minimum confidence threshold for auto-move (0.0-1.0, default: 0.7)',
      required: false
    },
    executeMode: {
      type: 'boolean',
      description: 'If true, actually move emails. If false (default), only return suggestions.',
      required: false
    },
    dryRun: {
      type: 'boolean',
      description: 'Alias for executeMode=false. Preview changes without moving.',
      required: false
    }
  },
  handler: async (params) => {
    try {
      const executeMode = params.executeMode ?? (params.dryRun === false);
      const minConfidence = params.minConfidence ?? 0.7;
      const maxEmails = params.maxEmails ?? 50;

      // Fetch emails from inbox
      const emailsResult = await communicateWithThunderbird({
        action: 'fetchEmails',
        accountId: params.accountId,
        folderId: 'inbox',
        limit: maxEmails
      });

      if (!emailsResult.success || !emailsResult.emails) {
        return {
          success: false,
          error: 'Failed to fetch emails from inbox'
        };
      }

      // Get available folders
      const foldersResult = await communicateWithThunderbird({
        action: 'listFolders',
        accountId: params.accountId
      });
      const folders = foldersResult.folders?.map((f: any) => f.name) || ['Inbox'];

      // Import AI service
      const { classifyEmailToFolder } = await import('./utils/aiService.ts');

      // Classify each email
      const results: any[] = [];
      const toMove: { emailId: string; targetFolder: string }[] = [];

      for (const email of emailsResult.emails) {
        // Fetch full email content
        const emailContent = await communicateWithThunderbird({
          action: 'fetchEmail',
          emailId: email.id
        });

        if (!emailContent.success) continue;

        // Classify
        const classification = await classifyEmailToFolder(
          email.id,
          emailContent.data,
          folders
        );

        const result = {
          emailId: email.id,
          subject: email.subject,
          from: email.from,
          suggestedFolder: classification.suggestedFolder,
          confidence: classification.confidence,
          reason: classification.reason,
          willMove: executeMode && classification.confidence >= minConfidence && classification.suggestedFolder !== 'Inbox'
        };

        results.push(result);

        if (result.willMove) {
          toMove.push({
            emailId: email.id,
            targetFolder: classification.suggestedFolder
          });
        }
      }

      // Execute moves if in execute mode
      let movedCount = 0;
      if (executeMode && toMove.length > 0) {
        for (const move of toMove) {
          const moveResult = await communicateWithThunderbird({
            action: 'moveEmail',
            emailId: move.emailId,
            targetFolder: move.targetFolder
          });
          if (moveResult.success) {
            movedCount++;
          }
        }
      }

      return {
        success: true,
        mode: executeMode ? 'execute' : 'preview',
        totalProcessed: results.length,
        wouldMoveCount: toMove.length,
        actuallyMovedCount: movedCount,
        minConfidence,
        results
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Learn from user feedback
addTool({
  name: 'learn_from_feedback',
  description: 'Teach the AI classifier by providing the correct folder for an email. This improves future classifications.',
  parameters: {
    emailId: {
      type: 'string',
      description: 'ID of the email',
      required: true
    },
    correctFolder: {
      type: 'string',
      description: 'The correct folder this email should be in',
      required: true
    }
  },
  handler: async (params) => {
    try {
      // Fetch email content
      const emailContent = await communicateWithThunderbird({
        action: 'fetchEmail',
        emailId: params.emailId
      });

      if (!emailContent.success) {
        return {
          success: false,
          error: 'Failed to fetch email content'
        };
      }

      // Learn from feedback
      const { learnFromFeedback } = await import('./utils/aiService.ts');
      const result = learnFromFeedback(
        params.emailId,
        emailContent.data,
        params.correctFolder
      );

      return {
        success: result.success,
        message: result.message,
        emailId: params.emailId,
        correctFolder: params.correctFolder
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// Move an email to a specific folder
addTool({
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
});

// Get training data and folder rules (for debugging/export)
addTool({
  name: 'get_ai_training_data',
  description: 'Get the current AI training data and folder classification rules (for debugging or export)',
  parameters: {},
  handler: async () => {
    try {
      const { getTrainingData, getFolderRules } = await import('./utils/aiService.ts');
      return {
        success: true,
        trainingData: getTrainingData(),
        folderRules: getFolderRules()
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
});

// ============== HELPER FUNCTIONS ==============

/**
 * Communicate with the Thunderbird extension
 *
 * There is deliberately NO mock fallback: if the extension is not connected the
 * call throws, and the tool handler turns that into `{ success: false, error }`.
 * A tool must never report success for something that did not happen.
 *
 * IMPLEMENTED: HTTP Polling Architecture
 *
 * Communication Flow:
 * 1. MCP server runs HTTP server on localhost:8642
 * 2. Thunderbird extension polls /api/messages every 2 seconds
 * 3. When MCP tool is called:
 *    - Message is queued with unique ID
 *    - Promise waits for response (5s timeout)
 *    - Extension picks up message and processes it
 *    - Extension POSTs response to /api/messages/{id}
 *    - Promise resolves with response
 *
 * Why HTTP Polling (vs Native Messaging):
 * - No system-level configuration required
 * - Works out-of-the-box
 * - Easier to debug and test
 * - Cross-platform compatible
 *
 * Limitations:
 * - 2-second polling latency
 * - Requires extension to be loaded in Thunderbird
 *
 * Resources:
 * - https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_messaging
 * - https://developer.thunderbird.net/add-ons/mailextensions
 *
 * @throws {Error} 'Thunderbird extension not connected' when no extension is connected
 * @throws {Error} the original transport error (e.g. timeout) when the extension fails to answer
 */
export async function communicateWithThunderbird(message: any): Promise<any> {
  // Fail loudly instead of inventing data: an agent must never be told that an
  // email was sent (or fetched) when nothing actually happened.
  if (!thunderbirdConnected) {
    throw new Error(NOT_CONNECTED_ERROR);
  }

  // Transport errors (timeout, HTTP failure, ...) are rethrown as-is so the
  // tool handlers can surface the real cause to the caller.
  return sendToThunderbirdHTTP(message);
}

/**
 * Send message to Thunderbird via HTTP polling
 *
 * 1. Generate unique message ID
 * 2. Add message to queue
 * 3. Wait for response (5s timeout)
 * 4. Extension picks up message via polling
 * 5. Extension POSTs response back
 * 6. Promise resolves
 */
async function sendToThunderbirdHTTP(message: any): Promise<any> {
  // Generate a unique message ID
  const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  return new Promise((resolve, reject) => {
    // Set up a timeout
    const timeout = setTimeout(() => {
      pendingRequests.delete(messageId);
      messageQueue.delete(messageId);
      reject(new Error('Timeout waiting for Thunderbird response'));
    }, 5000); // 5 second timeout

    // Store the resolver
    pendingRequests.set(messageId, (response: any) => {
      clearTimeout(timeout);
      pendingRequests.delete(messageId);
      resolve(response);
    });

    // Add message to queue (extension will pick it up via polling)
    messageQueue.set(messageId, { message, timestamp: Date.now() });
    console.log(`[MCP Server] Queued message ${messageId}:`, message.action);
  });
}

// ============== HTTP SERVER FOR EXTENSION COMMUNICATION ==============

/**
 * Setup HTTP server to communicate with Thunderbird extension
 * Only starts if ENABLE_HTTP_SERVER environment variable is set
 *
 * Importing this module never starts the server: callers (and tests) have to
 * call startHTTPServer() explicitly, optionally with their own port.
 */
let httpServer: any = null;

export function startHTTPServer(port: number = MCP_SERVER_PORT) {
  if (httpServer) {
    console.log('[MCP Server] HTTP server already running');
    return httpServer;
  }

  httpServer = serve({
    port,
    async fetch(req) {
    const url = new URL(req.url);

    // Extension status endpoint (extension announces it's connected)
    if (url.pathname === '/api/extension-status' && req.method === 'POST') {
      try {
        const body = await req.json();
        thunderbirdConnected = body.status === 'connected';
        console.log('[MCP Server] Extension status:', thunderbirdConnected ? 'CONNECTED' : 'DISCONNECTED');
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: 'Invalid request' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // Extension polls for pending messages
    if (url.pathname === '/api/messages' && req.method === 'GET') {
      const messages: any[] = [];
      for (const [id, data] of messageQueue.entries()) {
        messages.push({ id, ...data });
        // Don't remove - wait for response
      }
      return new Response(JSON.stringify({ messages }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Extension sends response to a message
    if (url.pathname.startsWith('/api/messages/') && req.method === 'POST') {
      const messageId = url.pathname.split('/').pop();
      try {
        const body = await req.json();
        const resolver = pendingRequests.get(messageId);
        if (resolver) {
          resolver(body);
          messageQueue.delete(messageId);
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: 'Invalid request' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // Health check
    if (url.pathname === '/health' && req.method === 'GET') {
      return new Response(JSON.stringify({
        status: 'ok',
        thunderbirdConnected,
        pendingMessages: messageQueue.size,
        timestamp: Date.now()
      }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response('Not Found', { status: 404 });
  },
});

console.log(`[MCP Server] HTTP API listening on http://localhost:${httpServer.port ?? port}`);

  return httpServer;
}

/**
 * Stop the HTTP bridge (used by tests to release the port).
 */
export function stopHTTPServer(): void {
  if (!httpServer) {
    return;
  }
  httpServer.stop(true);
  httpServer = null;
  thunderbirdConnected = false;
  messageQueue.clear();
  pendingRequests.clear();
}

// Start HTTP server if enabled (not during tests)
if (process.env.ENABLE_HTTP_SERVER === 'true') {
  startHTTPServer();
}

// Start the MCP server only when this file is the entry point. Importing the
// module (e.g. from tests) must stay side-effect free.
if (import.meta.main) {
  server.start().catch(console.error);
}

export default server;