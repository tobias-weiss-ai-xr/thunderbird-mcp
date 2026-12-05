// tests/integration.test.ts
// End-to-end tests for the Thunderbird MCP server, fully self-contained.
//
// The HTTP bridge is started in-process on an ephemeral port (same pattern as
// noMock.test.ts) and a simulated Thunderbird extension answers the polled
// messages over real HTTP. That exercises the complete loop without any
// external process:
//
//   MCP tool handler -> communicateWithThunderbird -> HTTP queue
//     -> simulated extension polls /api/messages -> POSTs /api/messages/{id}
//       -> promise resolves -> tool returns the extension's payload
//
// Run with: bun test tests/integration.test.ts  (no server needed)

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { getTool, startHTTPServer, stopHTTPServer } from '../src/index';
import type { BridgeRequest } from '../src/types/bridge';

let bridge: any;
let baseUrl = '';

beforeAll(() => {
  // Ephemeral port (0) so the suite runs alongside any other server or test.
  bridge = startHTTPServer(0);
  baseUrl = `http://localhost:${bridge.port}`;
});

afterAll(() => {
  stopHTTPServer();
});

async function announceConnected() {
  await fetch(`${baseUrl}/api/extension-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'connected' })
  });
}

/** Invoke an MCP tool handler directly (bypasses the MCP protocol layer). */
async function callTool(name: string, params: any = {}) {
  const tool = getTool(name);
  expect(tool).toBeDefined();
  return tool!.handler(params);
}

/**
 * Play the role of the extension: poll until one queued request shows up,
 * answer it with the given responder, and hand the request back to the test.
 * Always answers even if the responder throws, so the queue never leaks.
 */
async function answerQueued(responder: (message: BridgeRequest) => unknown): Promise<BridgeRequest> {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const poll = (await (await fetch(`${baseUrl}/api/messages`)).json()) as any;
    if (poll.messages.length > 0) {
      const { id, message } = poll.messages[0];
      let body: unknown;
      try {
        body = responder(message);
      } catch (error) {
        // Never leave the request hanging: answer with an error, then fail the test.
        await fetch(`${baseUrl}/api/messages/${id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ success: false, error: 'test responder threw' })
        });
        throw error;
      }
      const response = await fetch(`${baseUrl}/api/messages/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      expect(response.ok).toBe(true);
      return message as BridgeRequest;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out waiting for the MCP server to queue a message');
}

/** Full round-trip: drive one tool and have the simulated extension answer it. */
async function roundTrip(name: string, params: any, responder: (message: BridgeRequest) => unknown) {
  const [result, request] = await Promise.all([
    callTool(name, params),
    answerQueued(responder)
  ]);
  return { result, request };
}

describe('HTTP bridge endpoints', () => {
  test('health endpoint reports status before any extension connects', async () => {
    const response = await fetch(`${baseUrl}/health`);
    expect(response.status).toBe(200);
    const data: any = await response.json();
    expect(data.status).toBe('ok');
    expect(data.thunderbirdConnected).toBe(false);
    expect(typeof data.pendingMessages).toBe('number');
    expect(typeof data.timestamp).toBe('number');
  });

  test('extension can announce its connection and health flips to connected', async () => {
    const response = await fetch(`${baseUrl}/api/extension-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'connected', timestamp: Date.now() })
    });
    const data: any = await response.json();
    expect(data.success).toBe(true);

    const health: any = await (await fetch(`${baseUrl}/health`)).json();
    expect(health.thunderbirdConnected).toBe(true);
  });

  test('unknown endpoints return 404', async () => {
    const response = await fetch(`${baseUrl}/api/invalid-endpoint`);
    expect(response.status).toBe(404);
  });

  test('POST with invalid JSON returns 400', async () => {
    const response = await fetch(`${baseUrl}/api/extension-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid json{'
    });
    expect(response.status).toBe(400);
  });
});

describe('Full tool round-trips through the live bridge', () => {
  beforeEach(async () => {
    // The connection state persists across tests in this file; the "unannounced"
    // paths are covered by noMock.test.ts.
    await announceConnected();
  });

  test('fetch_emails returns exactly what the extension posts back', async () => {
    const emails = [{ id: 'email-1', subject: 'Hello', from: 'a@b.c' }];
    const { result, request } = await roundTrip('fetch_emails', { folderId: 'inbox' }, (msg) => {
      expect(msg.action).toBe('fetchEmails');
      expect(msg.folderId).toBe('inbox');
      return { success: true, emails };
    });
    expect(request.action).toBe('fetchEmails');
    expect(result).toEqual({ success: true, emails });
  });

  test('send_email forwards the built details (recipients arrays + resolved mode)', async () => {
    const { result, request }: any = await roundTrip('send_email', {
      to: 'one@example.com, two@example.com',
      cc: 'cc@example.com',
      subject: 'S',
      body: 'B',
      mode: 'send',
      inReplyTo: '<x@example.com>'
    }, (msg) => {
      expect(msg.action).toBe('sendEmail');
      expect(msg.to).toEqual(['one@example.com', 'two@example.com']);
      expect(msg.cc).toEqual(['cc@example.com']);
      expect(msg.mode).toBe('sendNow'); // mode "send" resolves to Thunderbird's sendNow
      expect(msg.inReplyTo).toBe('<x@example.com>');
      return { success: true, mode: 'sendNow', message: 'queued' };
    });

    // The handler answers in the tool's own vocabulary and keeps TB's enum visible.
    expect(result).toMatchObject({ success: true, mode: 'send', thunderbirdMode: 'sendNow' });
  });

  test('send_email defaults mode to later -> sendLater', async () => {
    const { result }: any = await roundTrip('send_email', { to: 'a@b.c', subject: 'S', body: 'B' }, () => ({
      success: true,
      mode: 'sendLater',
      message: 'queued'
    }));
    expect(result.mode).toBe('later');
    expect(result.thunderbirdMode).toBe('sendLater');
  });

  test('send_email forwards mode draft and echoes it back', async () => {
    const { result }: any = await roundTrip('send_email', { to: 'a@b.c', subject: 'S', body: 'B', mode: 'draft' }, () => ({
      success: true,
      mode: 'draft',
      message: 'saved',
      draftId: 'draft-1'
    }));
    expect(result).toMatchObject({ success: true, mode: 'draft', thunderbirdMode: 'draft' });
  });

  test('create_event passes the full event through', async () => {
    const { result, request }: any = await roundTrip('create_event', { title: 'Meeting', start: '2026-01-01T10:00:00Z', end: '2026-01-01T11:00:00Z' }, () => ({
      success: true,
      event: { id: 'event-1', title: 'Meeting' }
    }));
    expect(request.action).toBe('createEvent');
    expect(result).toEqual({ success: true, event: { id: 'event-1', title: 'Meeting' } });
  });

  test('batch_delete_emails forwards the ids and surfaces the result', async () => {
    const { result, request }: any = await roundTrip('batch_delete_emails', { emailIds: ['1', '2'] }, () => ({
      success: true,
      message: '2 emails deleted'
    }));
    expect(request.action).toBe('batchDeleteEmails');
    expect(request.ids).toEqual(['1', '2']);
    expect(result).toEqual({ success: true, message: '2 emails deleted' });
  });

  test('an extension error surfaces as a failure, not as fabricated data', async () => {
    // Regression: a list tool must not turn the extension's error into
    // `{ success: true, <list>: [] }`.
    for (const [name, emptyKey] of [
      ['get_folders', 'folders'],
      ['fetch_events', 'events'],
      ['fetch_contacts', 'contacts']
    ] as const) {
      const { result }: any = await roundTrip(name, {}, () => ({ success: false, error: 'boom' }));
      expect(result.success).toBe(false);
      expect(result.error).toBe('boom');
      expect(result).not.toHaveProperty(emptyKey);
    }
  });

  test('two round-trips in a row each get their own message and answer', async () => {
    const first = await roundTrip('fetch_emails', {}, () => ({ success: true, emails: [{ id: '1' }] }));
    expect((first.result as any).emails).toEqual([{ id: '1' }]);

    const second = await roundTrip('fetch_events', {}, () => ({ success: true, events: [{ id: 'e1' }] }));
    expect((second.result as any).events).toEqual([{ id: 'e1' }]);
  });
});
