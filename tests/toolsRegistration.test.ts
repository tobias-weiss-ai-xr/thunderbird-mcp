// tests/toolsRegistration.test.ts
// Regression tests for the tool registry: every expected MCP tool name must be
// registered exactly once. This guards against losing or duplicating a tool
// during the index.ts monolith split (src/tools/*).

import { describe, expect, test } from 'bun:test';
import { getTool, getTools } from '../src/index';

const EXPECTED_TOOLS: string[] = [
  'fetch_emails',
  'send_email',
  'delete_email',
  'batch_delete_emails',
  'batch_archive_emails',
  'fetch_events',
  'create_event',
  'delete_event',
  'fetch_contacts',
  'create_contact',
  'delete_contact',
  'list_automation_rules',
  'upsert_automation_rule',
  'delete_automation_rule',
  'analyze_email',
  'categorize_emails',
  'generate_draft_reply',
  'get_folders',
  'classify_email',
  'get_outbox'
];

describe('tools registration', () => {
  test('every expected tool name is registered exactly once', () => {
    const allTools = getTools();
    const names = allTools.map((tool) => tool.name);

    for (const expected of EXPECTED_TOOLS) {
      expect(names.filter((name) => name === expected)).toHaveLength(1);
    }
  });

  test('getTool returns the registered definition for each expected tool', () => {
    for (const expected of EXPECTED_TOOLS) {
      const tool = getTool(expected);
      expect(tool).toBeDefined();
      expect(tool!.name).toBe(expected);
    }
  });

  test('registry has no duplicate tool names at all', () => {
    const names = getTools().map((tool) => tool.name);
    const unique = new Set(names);
    expect(names).toHaveLength(unique.size);
  });
});
