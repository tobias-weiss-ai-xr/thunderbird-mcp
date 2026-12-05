// tests/noMock.test.ts
// Regression tests for the "no mock fallback" contract:
// when no Thunderbird extension is connected every MCP tool must fail with a
// clear error instead of returning fabricated data.
//
// Run with: bun test tests/noMock.test.ts

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import {
  NOT_CONNECTED_ERROR,
  getTool,
  startHTTPServer,
  stopHTTPServer
} from '../src/index';

let bridge: any = null;
let baseUrl = '';

beforeAll(() => {
  // Start the HTTP bridge explicitly on an ephemeral port. Importing the module
  // has no side effects (no server is started by the import itself), so this
  // works with ENABLE_HTTP_SERVER unset/false.
  bridge = startHTTPServer(0);
  baseUrl = `http://localhost:${bridge.port}`;
});

afterAll(() => {
  stopHTTPServer();
});

afterEach(async () => {
  // Keep the extension disconnected for every test.
  await fetch(`${baseUrl}/api/extension-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'disconnected' })
  });
});

async function callTool(name: string, params: any = {}) {
  const tool = getTool(name);
  expect(tool).toBeDefined();
  return tool!.handler(params);
}

describe('No mock fallback - HTTP bridge', () => {
  test('module can be imported and the bridge started without side effects', () => {
    expect(bridge).toBeDefined();
    expect(typeof bridge.port).toBe('number');
  });

  test('health endpoint reports the extension as disconnected', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    const data: any = await response.json();
    expect(data.status).toBe('ok');
    expect(data.thunderbirdConnected).toBe(false);
  });
});

describe('No mock fallback - disconnected extension', () => {
  test('fetch_emails fails with a "not connected" error and no emails', async () => {
    const result: any = await callTool('fetch_emails', {});

    expect(result).toBeDefined();
    expect(result.success).toBe(false);
    expect(typeof result.error).toBe('string');
    expect(result.error).toContain('not connected');
    expect(result.error).toBe(NOT_CONNECTED_ERROR);
    expect(result).not.toHaveProperty('emails');
    expect(result).not.toHaveProperty('events');
    expect(result).not.toHaveProperty('message');
  });

  test('send_email fails with a "not connected" error and no fake confirmation', async () => {
    const result: any = await callTool('send_email', {
      to: 'someone@example.com',
      subject: 'Hello',
      body: 'This must never be reported as sent.'
    });

    expect(result).toBeDefined();
    expect(result.success).toBe(false);
    expect(typeof result.error).toBe('string');
    expect(result.error).toContain('not connected');
    expect(result.error).toBe(NOT_CONNECTED_ERROR);
    expect(result).not.toHaveProperty('message');
    expect(result).not.toHaveProperty('emails');
    expect(result).not.toHaveProperty('events');
  });

  test('fetch_events fails with a "not connected" error and no events', async () => {
    const result: any = await callTool('fetch_events', {});

    expect(result).toBeDefined();
    expect(result.success).toBe(false);
    expect(typeof result.error).toBe('string');
    expect(result.error).toContain('not connected');
    expect(result.error).toBe(NOT_CONNECTED_ERROR);
    expect(result).not.toHaveProperty('events');
    expect(result).not.toHaveProperty('emails');
    expect(result).not.toHaveProperty('message');
  });

  test('every bridge-backed tool fails the same way when disconnected', async () => {
    const bridgeBackedTools: Array<[string, any]> = [
      ['fetch_emails', {}],
      ['fetch_events', {}],
      ['fetch_contacts', {}],
      ['get_folders', {}],
      ['send_email', { to: 'a@b.c', subject: 's', body: 'b' }],
      ['delete_email', { emailId: 'email-1' }],
      ['batch_delete_emails', { emailIds: ['email-1'] }],
      ['batch_archive_emails', { emailIds: ['email-1'] }],
      ['create_event', { title: 't', start: '2024-01-01T10:00:00Z', end: '2024-01-01T11:00:00Z' }],
      ['delete_event', { eventId: 'event-1' }],
      ['create_contact', { name: 'n', email: 'c@d.e' }],
      ['delete_contact', { contactId: 'contact-1' }],
      ['move_email', { emailId: 'email-1', targetFolder: 'Archive' }],
      ['analyze_email', { emailId: 'email-1' }],
      ['categorize_emails', { emailIds: ['email-1'] }],
      ['generate_draft_reply', { emailId: 'email-1' }],
      ['classify_email', { emailId: 'email-1' }],
      ['auto_sort_inbox', {}],
      ['learn_from_feedback', { emailId: 'email-1', correctFolder: 'Archive' }]
    ];

    for (const [name, params] of bridgeBackedTools) {
      const result: any = await callTool(name, params);

      expect(result).toBeDefined();
      expect(result.success).toBe(false);
      expect(typeof result.error).toBe('string');
      expect(result.error).toContain('not connected');
      // No fabricated payloads leak out with the failure.
      expect(result).not.toHaveProperty('emails');
      expect(result).not.toHaveProperty('events');
      expect(result).not.toHaveProperty('contacts');
      expect(result).not.toHaveProperty('folders');
      expect(result).not.toHaveProperty('message');
      expect(result).not.toHaveProperty('analysis');
      expect(result).not.toHaveProperty('draft');
      expect(result).not.toHaveProperty('categorizedEmails');
      expect(result).not.toHaveProperty('results');
    }
  });

  test('a connected-but-silent extension surfaces the transport error, not mock data', async () => {
    // Announce a connection, but never answer the queued message.
    await fetch(`${baseUrl}/api/extension-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'connected' })
    });

    const result: any = await callTool('fetch_emails', {});

    expect(result.success).toBe(false);
    expect(result.error).toContain('Timeout waiting for Thunderbird response');
    expect(result).not.toHaveProperty('emails');

    // The message must not linger in the queue after the timeout.
    const messagesResponse = await fetch(`${baseUrl}/api/messages`);
    const messagesData: any = await messagesResponse.json();
    expect(messagesData.messages).toHaveLength(0);
  }, 20000);
});

describe('HTTP bridge bind address', () => {
  // The bridge has no authentication and carries mail content: loopback only.
  test('listens on 127.0.0.1, not on all interfaces', () => {
    expect(bridge.hostname).toBe('127.0.0.1');
  });

  // The live extension announces itself only once at startup: a server started later
  // must still recognise it, and the periodic poll is that proof.
  // The extension polls every 2 s while a request is still pending: a message
  // handed out twice would run a slow action (sending!) twice.
  test('hands each queued message out exactly once', async () => {
    await fetch(`${baseUrl}/api/extension-status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'connected' }) });
    const pending: any = callTool('fetch_emails', {});
    const first: any = await (await fetch(`${baseUrl}/api/messages`)).json();
    expect(first.messages).toHaveLength(1);
    const second: any = await (await fetch(`${baseUrl}/api/messages`)).json();
    expect(second.messages).toHaveLength(0);
    await fetch(`${baseUrl}/api/messages/${first.messages[0].id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ success: true, emails: [] }) });
    const result = await pending;
    expect(result.error).toBeUndefined();
  });

  test('a poll from the extension marks it as connected', async () => {
    const before = await (await fetch(`${baseUrl}/health`)).json();
    expect(before.thunderbirdConnected).toBe(false);
    const poll = await (await fetch(`${baseUrl}/api/messages`)).json();
    expect(poll).toEqual({ messages: [] });
    const after = await (await fetch(`${baseUrl}/health`)).json();
    expect(after.thunderbirdConnected).toBe(true);
  });
});
