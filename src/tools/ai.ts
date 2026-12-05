// src/tools/ai.ts
// AI-powered email analysis / categorization / sorting tool definitions.

import { communicateWithThunderbird } from '../bridge/http.ts';
import type { ToolDefinition } from '../types/bridge.ts';

export const aiTools: ToolDefinition[] = [
  {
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
        const { analyzeEmail } = await import('../utils/aiService.ts');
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
  },
  {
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
        const { categorizeEmail } = await import('../utils/aiService.ts');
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
  },
  {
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
        const { generateDraftReply } = await import('../utils/aiService.ts');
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
  },
  {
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
        const { classifyEmailToFolder } = await import('../utils/aiService.ts');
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
  },
  {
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
        const { classifyEmailToFolder } = await import('../utils/aiService.ts');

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
  },
  {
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
        const { learnFromFeedback } = await import('../utils/aiService.ts');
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
  },
  {
    name: 'get_ai_training_data',
    description: 'Get the current AI training data and folder classification rules (for debugging or export)',
    parameters: {},
    handler: async () => {
      try {
        const { getTrainingData, getFolderRules } = await import('../utils/aiService.ts');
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
  }
];
