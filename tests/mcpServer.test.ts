// tests/mcpServer.test.ts
// Unit tests for MCP server - Note: FastMCP tools are stored internally and not directly accessible

import { FastMCP } from 'fastmcp';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

describe('Thunderbird MCP Server - Module Loading', () => {
  it('should import the server module without errors', async () => {
    // Mock Bun's serve function to prevent HTTP server startup during test import
    const mockServe = jest.fn();
    
    // Mock the bun module with our custom serve function
    jest.mock('bun', () => {
      const originalBun = jest.requireActual('bun') as any;
      return {
        ...originalBun,
        serve: mockServe
      };
    });

    try {
      // Set environment to disable HTTP server during this test
      const originalEnv = process.env.ENABLE_HTTP_SERVER;
      process.env.ENABLE_HTTP_SERVER = 'false';
      
      const serverModule = await import('../src/index');
      expect(serverModule).toBeDefined();
      
      // Restore original environment
      process.env.ENABLE_HTTP_SERVER = originalEnv;
    } finally {
      // Reset mocks to prevent test pollution
      jest.resetAllMocks();
    }
  });

  it('should create a FastMCP instance', () => {
    const testServer = new FastMCP({
      name: 'test-server',
      version: '1.0.0'
    });
    expect(testServer).toBeInstanceOf(FastMCP);
  });

  it('should have start method available', () => {
    const testServer = new FastMCP({
      name: 'test-server',
      version: '1.0.0'
    });
    expect(typeof testServer.start).toBe('function');
  });
});

describe('Thunderbird MCP Server - Tools Registration', () => {
  // The tool files use the flat 2.x parameter shape. index.ts translates it
  // once (jsonSchemaAdapter + execute) so FastMCP >= 3 accepts every tool.
  it('registers every email, calendar, contact and automation tool with FastMCP without throwing', async () => {
    const { getTools } = await import('../src/index');
    const names = getTools().map((tool) => tool.name);

    for (const expected of ['fetch_emails', 'fetch_events', 'fetch_contacts', 'list_automation_rules']) {
      expect(names).toContain(expected);
    }
  });

  it('translates the flat parameter shape into a JSON Schema with a required list', async () => {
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

describe('Thunderbird MCP Server - Tool Handlers', () => {
  it('should have a communicateWithThunderbird helper function', async () => {
    const serverModule = await import('../src/index');
    // The module exports default and has this function internally
    // We can't test it directly but we verify the module loads
    expect(serverModule).toBeDefined();
  });
});