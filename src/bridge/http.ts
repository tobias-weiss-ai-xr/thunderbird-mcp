// src/bridge/http.ts
// HTTP polling bridge to the Thunderbird extension.
//
// This module owns the extension connection flag, the message queue, the
// pending-request resolvers and the HTTP endpoints the extension polls
// (/api/messages, /api/messages/{id}, /api/extension-status, /health).
//
// There is deliberately NO mock fallback: when the extension is not connected
// communicateWithThunderbird() throws and tool handlers turn that into
// `{ success: false, error }`. A tool must never report success for something
// that did not actually happen.
//
// Importing this module never starts the server; callers (and tests) have to
// call startHTTPServer() explicitly, optionally with their own port.

import { serve } from 'bun';
import type { BridgeRequest, BridgeResponse, MessageId } from '../types/bridge.ts';

export const MCP_SERVER_PORT = 8642;

/**
 * Error message used whenever a tool is called without a connected extension.
 * Exported so tests and callers can match on the exact wording.
 */
export const NOT_CONNECTED_ERROR = 'Thunderbird extension not connected';

/** Resolver stored in pendingRequests, invoked when the extension answers. */
export type PendingResolver = (response: BridgeResponse) => void;

// Communication state
let thunderbirdConnected = false;
const messageQueue = new Map<MessageId, { message: BridgeRequest; timestamp: number }>();
// Ids already handed to the extension: a pending message is polled for every
// 2 s and must not be dispatched twice (a slow send would go out twice).
const handedOut = new Set<MessageId>();
const pendingRequests = new Map<MessageId, PendingResolver>();

let httpServer: any = null;

/**
 * Is a Thunderbird extension currently connected?
 */
export function isThunderbirdConnected(): boolean {
  return thunderbirdConnected;
}

/**
 * Communicate with the Thunderbird extension.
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
 * @throws {Error} 'Thunderbird extension not connected' when no extension is connected
 * @throws {Error} the original transport error (e.g. timeout) when the extension fails to answer
 */
export async function communicateWithThunderbird(message: BridgeRequest): Promise<BridgeResponse> {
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
export async function sendToThunderbirdHTTP(message: BridgeRequest): Promise<BridgeResponse> {
  // Generate a unique message ID
  const messageId: MessageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  return new Promise<BridgeResponse>((resolve, reject) => {
    // Set up a timeout
    const timeout = setTimeout(() => {
      pendingRequests.delete(messageId);
      messageQueue.delete(messageId);
      handedOut.delete(messageId);
      reject(new Error('Timeout waiting for Thunderbird response'));
    }, message.action === 'sendEmail' ? 15000 : 5000); // sending may search folders for the original and open a compose window

    // Store the resolver
    pendingRequests.set(messageId, (response: BridgeResponse) => {
      clearTimeout(timeout);
      pendingRequests.delete(messageId);
      resolve(response);
    });

    // Add message to queue (extension will pick it up via polling)
    messageQueue.set(messageId, { message, timestamp: Date.now() });
    console.log(`[MCP Server] Queued message ${messageId}:`, message.action);
  });
}

/**
 * Setup HTTP server to communicate with Thunderbird extension.
 * Only starts if ENABLE_HTTP_SERVER environment variable is set, or when a
 * caller (e.g. a test) invokes startHTTPServer() explicitly.
 */
export function startHTTPServer(port: number = MCP_SERVER_PORT) {
  if (httpServer) {
    console.log('[MCP Server] HTTP server already running');
    return httpServer;
  }

  httpServer = serve({
    hostname: '127.0.0.1', // loopback only: the bridge has no auth and carries mail content
    port,
    async fetch(req) {
      const url = new URL(req.url);

      // Extension status endpoint (extension announces it's connected)
      if (url.pathname === '/api/extension-status' && req.method === 'POST') {
        try {
          const body: any = await req.json();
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
        // A poll is proof of life: the extension announces itself only once at
        // startup, so a server started after Thunderbird would never see that.
        if (!thunderbirdConnected) {
          thunderbirdConnected = true;
          console.log('[MCP Server] Extension status: CONNECTED (poll)');
        }
        const messages: any[] = [];
        for (const [id, data] of messageQueue.entries()) {
          if (handedOut.has(id)) continue;
          handedOut.add(id);
          messages.push({ id, ...data });
        }
        return new Response(JSON.stringify({ messages }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Extension sends response to a message
      if (url.pathname.startsWith('/api/messages/') && req.method === 'POST') {
        const messageId = url.pathname.split('/').pop() as MessageId;
        try {
          const body = await req.json();
          const resolver = pendingRequests.get(messageId);
          if (resolver) {
            resolver(body as BridgeResponse);
            messageQueue.delete(messageId);
            handedOut.delete(messageId);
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
    }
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
