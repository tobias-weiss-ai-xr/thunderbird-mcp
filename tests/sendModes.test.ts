// tests/sendModes.test.ts
// Tests for the SEND-LATER feature:
//   - send_email tool: mode (later|send|draft, default later), inReplyTo
//   - buildSendDetails pure helper (mode mapping, recipients)
//   - extension/background.js source-level checks (testable without Thunderbird)
//
// Run with: bun test tests/sendModes.test.ts

import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { getTool } from '../src/index';
import { buildSendDetails } from '../src/tools/email';

describe('send_email tool definition', () => {
  const parameters = getTool('send_email')!.parameters;

  test('mode parameter defaults to "later" and allows later|send|draft', () => {
    expect(parameters.mode.default).toBe('later');
    expect(parameters.mode.enum).toEqual(['later', 'send', 'draft']);
    expect(parameters.mode.required).toBe(false);
  });

  test('inReplyTo is declared; references is kept only as a deprecated no-op', () => {
    expect(parameters.inReplyTo.type).toBe('string');
    expect(parameters.references.type).toBe('string');
    expect(parameters.references.description).toContain('Deprecated');
  });
});

describe('buildSendDetails', () => {
  test('maps later -> sendLater, send -> sendNow, draft -> draft', () => {
    expect(buildSendDetails({ mode: 'later' }).mode).toBe('sendLater');
    expect(buildSendDetails({ mode: 'send' }).mode).toBe('sendNow');
    expect(buildSendDetails({ mode: 'draft' }).mode).toBe('draft');
  });

  test('defaults to sendLater when no mode is given', () => {
    expect(buildSendDetails({}).mode).toBe('sendLater');
    expect(buildSendDetails({ to: 'a@b.c', subject: 's', body: 'b' }).mode).toBe('sendLater');
  });

  // Verified against comm-central (TB 153): Thunderbird keeps only X- entries of
  // customHeaders and NewMessageDetails has no references field, so threading
  // headers must not travel in the details at all.
  test('carries no threading headers, whatever inReplyTo/references say', () => {
    expect(buildSendDetails({ inReplyTo: '<x@example.com>', references: '<p@example.com>' })).toEqual({
      to: [],
      cc: [],
      bcc: [],
      subject: '',
      body: '',
      mode: 'sendLater'
    });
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

  test('the handler passes inReplyTo through to the extension and nothing else threading-related', () => {
    const emailTs = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'email.ts'), 'utf8');
    expect(emailTs).toContain('inReplyTo: params.inReplyTo');
    expect(emailTs).not.toContain('customHeaders');
    expect(emailTs).not.toContain('emails: result.emails || []'); // an extension error must not become an empty success
    expect(emailTs).toContain("thunderbirdMode: result.mode, mode: params.mode ?? 'later'"); // answer in the tool's own vocabulary
  });
});

describe('extension background.js source', () => {
  const backgroundPath = path.join(__dirname, '..', 'extension', 'background.js');
  const source = fs.readFileSync(backgroundPath, 'utf8');

  test('contains exactly one "async function batchArchiveEmails" definition', () => {
    const matches = source.match(/async function batchArchiveEmails/g) || [];
    expect(matches.length).toBe(1);
  });

  // The only API path that sets In-Reply-To/References is a reply window on the
  // original message; a missing original (or TB 90-152) falls back to beginNew.
  test('threads via messages.query + compose.beginReply, otherwise beginNew / messages.sendMessage', () => {
    expect(source).toContain('messages.query({');
    expect(source).toContain('headerMessageId: String(request.inReplyTo)');
    expect(source).toContain("compose.beginReply(replyToId, 'replyToSender', details)");
    expect(source).toContain('compose.beginNew(');
    expect(source).toContain('messages.sendMessage(');
    expect(source).not.toContain('customHeaders');
  });

  // Verified against comm-central schemas: messages.remove, messages.update
  // ({newFolderId}), folders.list and contacts.remove do not exist.
  test('uses the real delete/archive/folder/contact APIs', () => {
    expect(source).not.toContain('messages.remove(');
    expect(source).toContain('messages.delete(');
    expect(source).toContain('messages.archive(');
    expect(source).not.toContain('newFolderId');
    expect(source).not.toContain('folders.list(');
    expect(source).toContain('folders.getSubFolders(account.id, true)');
    expect(source).toContain('folders.getSubFolders(accountId, true)');
    expect(source).not.toContain('contacts.remove(');
    expect(source).toContain('contacts.delete(');
    // messages.list pages through a MessageList on TB 115+ (an array on older versions)
    expect(source.match(/await listMessages\(/g)?.length).toBe(2);
    expect(source).toContain('messages.continueList(');
    expect(source).toContain('listMessages(folder.id, limit - emails.length)'); // stop paging once the caller has enough
    // Thunderbird message ids are integers while the tool schemas declare strings
    expect(source.match(/Number\(request\.emailId\)/g)?.length).toBe(3);
    expect(source.match(/request\.ids\.map\(Number\)/g)?.length).toBe(2);
  });

  test('requests every permission the called Thunderbird APIs require', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));
    for (const permission of [
      'accountsRead', 'messagesRead', 'messagesMove', 'messagesDelete',
      'messages.send', 'messages.save', 'compose.send', 'compose.save',
      // The extension must target 127.0.0.1:8644 — localhost can resolve to
      // ::1 on hosts where the server binds IPv4 only.
      'http://127.0.0.1:8644/*'
    ]) {
      expect(manifest.permissions).toContain(permission);
    }
  });
});
