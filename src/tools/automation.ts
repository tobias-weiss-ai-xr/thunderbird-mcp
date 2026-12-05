// src/tools/automation.ts
// Automation rule tool definitions for the Thunderbird MCP server.

import type { ToolDefinition } from '../types/bridge.ts';

export const automationTools: ToolDefinition[] = [
  {
    name: 'list_automation_rules',
    description: 'List all email automation rules',
    parameters: {},
    handler: async () => {
      try {
        const { loadRulesExported } = await import('../utils/rulesEngine.js');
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
  },
  {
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
        const { upsertRule } = await import('../utils/rulesEngine.js');
        const result = upsertRule(params.rule);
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
        const { deleteRule } = await import('../utils/rulesEngine.js');
        const result = deleteRule(params.ruleId);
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
