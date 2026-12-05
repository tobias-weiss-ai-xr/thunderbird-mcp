// tests/sendModes.test.ts
// Tests for the SEND-LATER feature:
//   - send_email tool: mode (later|send|draft, default later), inReplyTo, references
//   - buildSendDetails pure helper (mode mapping, references default, In-Reply-To header)
//   - extension/background.js source-level checks (testable without Thunderbird)
//
// Run with: bun test tests/sendModes.test.ts

import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { getTool } from '../src/index';
import { buildSendDetails } from '../src/tools/email';

describe('send_email tool definition', () => {
  const tool = getTool('send_email');

  test('send_email tool is registered', () => {
    expect(tool).toBeDefined();
  });

  test('mode parameter defaults to "later" and allows later|send|draft', () => {
    expect(tool!.parameters.mode).toBeDefined();
    expect(tool!.parameters.mode.default).toBe('later');
    expect(tool!.parameters.mode.enum).toEqual(['later', 'send', 'draft']);
    expect(tool!.parameters.mode.required).toBe(false);
  });

  test('inReplyTo and references parameters are declared', () => {
    expect(tool!.parameters.inReplyTo).toBeDefined();
    expect(tool!.parameters.inReplyTo.type).toBe('string');
    expect(tool!.parameters.references).toBeDefined();
    expect(tool!.parameters.references.type).toBe('string');
  });
});

describe('buildSendDetails mode mapping', () => {
  test('maps later -> sendLater, send -> sendNow, draft -> draft', () => {
    expect(buildSendDetails({ mode: 'later' }).mode).toBe('sendLater');
    expect(buildSendDetails({ mode: 'send' }).mode).toBe('sendNow');
    expect(buildSendDetails({ mode: 'draft' }).mode).toBe('draft');
  });

  test('defaults to sendLater when no mode is given', () => {
    expect(buildSendDetails({}).mode).toBe('sendLater');
    expect(buildSendDetails({ to: 'a@b.c', subject: 's', body: 'b' }).mode).toBe('sendLater');
  });
});

describe('buildSendDetails threading headers', () => {
  test('splits references on whitespace', () => {
    const details = buildSendDetails({
      mode: 'later',
      inReplyTo: '<a@example.com>',
      references: '<a@example.com> <b@example.com> <c@example.com>'
    });
    expect(details.references).toEqual(['<a@example.com>', '<b@example.com>', '<c@example.com>']);
  });

  test('defaults references to [inReplyTo] and adds an In-Reply-To custom header', () => {
    const details = buildSendDetails({ mode: 'later', inReplyTo: '<x@example.com>' });
    expect(details.references).toEqual(['<x@example.com>']);
    expect(details.customHeaders).toEqual([{ name: 'In-Reply-To', value: '<x@example.com>' }]);
  });

  test('without inReplyTo/references yields references [] and no In-Reply-To header', () => {
    const details = buildSendDetails({ mode: 'send' });
    expect(details.references).toEqual([]);
    expect(details.customHeaders).toEqual([]);
  });

  test('keeps recipient arrays and normalizes comma-separated recipients', () => {
    const details = buildSendDetails({
      to: ['one@example.com', 'two@example.com'],
      cc: 'cc1@example.com, cc2@example.com',
      bcc: ['bcc@example.com']
    });
    expect(details.to).toEqual(['one@example.com', 'two@example.com']);
    expect(details.cc).toEqual(['cc1@example.com', 'cc2@example.com']);
    expect(details.bcc).toEqual(['bcc@example.com']);
  });
});

describe('extension background.js source', () => {
  const backgroundPath = path.join(__dirname, '..', 'extension', 'background.js');
  const source = fs.readFileSync(backgroundPath, 'utf8');

  test('contains exactly one "async function batchArchiveEmails" definition', () => {
    const matches = source.match(/async function batchArchiveEmails/g) || [];
    expect(matches.length).toBe(1);
  });

  test('uses messages.sendMessage (TB 153+) and compose.beginNew (TB 90-152 fallback)', () => {
    expect(source).toContain('messages.sendMessage');
    expect(source).toContain('compose.beginNew');
  });
});
