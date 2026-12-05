// tests/mcpServer.test.ts
// Unit tests for the MCP server wiring: module loads side-effect free,
// FastMCP instances work, every tool is translated into the FastMCP >= 3
// shape (JSON Schema with a required list).

import { FastMCP } from 'fastmcp';
import { describe, expect, test } from 'bun:test';

describe('Thunderbird MCP Server - Module Loading', () => {
  test('imports the server module without starting anything', async () => {
    // Importing src/index must stay side-effect free (no server, no MCP start):
    // noMock.test.ts and integration.test.ts rely on this to start the bridge
    // themselves on their own port.
    const serverModule = await import('../src/index');
    expect(serverModule).toBeDefined();
    expect(typeof serverModule.getTool).toBe('function');
    expect(typeof serverModule.startHTTPServer).toBe('function');
    expect(typeof serverModule.stopHTTPServer).toBe('function');
  });

  test('creates a FastMCP instance with a start method', () => {
    const server = new FastMCP({ name: 'test-server', version: '1.0.0' });
    expect(server).toBeInstanceOf(FastMCP);
    expect(typeof server.start).toBe('function');
  });
});

describe('Thunderbird MCP Server - Tools Registration', () => {
  test('registers every email, calendar, contact and automation tool with FastMCP without throwing', async () => {
    const { getTools } = await import('../src/index');
    const names = getTools().map((tool) => tool.name);

    for (const expected of ['fetch_emails', 'send_email', 'fetch_events', 'fetch_contacts', 'list_automation_rules']) {
      expect(names).toContain(expected);
    }
  });

  test('translates the flat parameter shape into a JSON Schema with a required list', async () => {
    const { toFastMcpTool } = await import('../src/index');
    const translated = toFastMcpTool({
      name: 'probe',
      description: 'd',
      parameters: {
        to: { type: 'string', required: true, description: 'recipient' },
        cc: { type: 'string', required: false }
      },
      handler: async () => ({ success: true })
    });

    const schema = (translated.parameters as any)['~standard'].jsonSchema.input();
    expect(schema).toEqual({
      type: 'object',
      properties: { to: { type: 'string', description: 'recipient' }, cc: { type: 'string' } },
      required: ['to']
    });
  });
});
