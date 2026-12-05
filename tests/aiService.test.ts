// tests/aiService.test.ts
// Unit tests for the rule-based AI service (src/utils/aiService.ts).
// All functions are pure (no browser, no I/O), so these need no mocking.
//
// Run with: bun test tests/aiService.test.ts

import { describe, expect, test } from 'bun:test';
import {
  analyzeEmail,
  categorizeEmail,
  classifyEmailToFolder,
  generateDraftReply,
  getFolderRules,
  importTrainingData,
  initializeFolderRules,
  learnFromFeedback,
  getTrainingData
} from '../src/utils/aiService';

const baseContent = { subject: 'Re: Project update', body: 'Please send the report by Friday.', from: 'alice@company.com' };

describe('analyzeEmail', () => {
  test('detects positive sentiment and collects key phrases', async () => {
    const analysis = await analyzeEmail('e1', {
      subject: 'Thank you!',
      body: 'This is great, I really appreciate your work.',
      from: 'a@b.c',
      date: '2026-01-01'
    }, { includeSentiment: true });

    expect(analysis.emailId).toBe('e1');
    expect(analysis.sentiment?.sentiment).toBe('positive');
    expect(analysis.sentiment?.keyPhrases).toContain('thank');
    expect(analysis.sentiment?.keyPhrases).toContain('great');
    expect(analysis.sentiment?.confidence).toBeGreaterThan(0.5);
  });

  test('detects negative sentiment only when clearly outweighed', async () => {
    const analysis = await analyzeEmail('e2', {
      subject: 'Problem with the order',
      body: 'I am very frustrated, this error is terrible.',
      from: 'a@b.c',
      date: '2026-01-01'
    }, { includeSentiment: true });

    expect(analysis.sentiment?.sentiment).toBe('negative');
  });

  test('defaults to neutral when positive and negative balance out', async () => {
    const analysis = await analyzeEmail('e3', {
      subject: 'Re: hello',
      body: 'thanks, but there is a problem',
      from: 'a@b.c',
      date: '2026-01-01'
    }, { includeSentiment: true });

    // thanks(1) vs problem(1) -> 1 > 1+1 is false and 1 > 1+1 is false -> neutral
    expect(analysis.sentiment?.sentiment).toBe('neutral');
  });

  test('omits sentiment when includeSentiment is not requested', async () => {
    const analysis = await analyzeEmail('e4', { subject: 's', body: 'b', from: 'a@b.c', date: '2026-01-01' });
    expect(analysis.sentiment).toBeUndefined();
  });

  test('extracts emails, dates and capitalized names as entities', async () => {
    const analysis = await analyzeEmail('e5', {
      subject: 'Invoice for John Smith',
      body: 'Pay the invoice to accounts@example.com on 12/05/2026.',
      from: 'boss@example.com',
      date: '2026-01-01'
    }, { extractEntities: true });

    expect(analysis.entities).toBeDefined();
    const texts = (analysis.entities ?? []).map((e) => `${e.type}:${e.text}`);
    expect(texts).toContain('email:accounts@example.com');
    expect(texts).toContain('email:boss@example.com'); // the sender is always added
    expect(texts.some((t) => t.startsWith('date:') && t.includes('12/05/2026'))).toBe(true);
    expect(texts).toContain('person:John Smith');
  });

  test('generates a summary from the first sentence and detects work categories', async () => {
    const analysis = await analyzeEmail('e6', {
      subject: 'Project report',
      body: 'The project report is done. Please review the summary.',
      from: 'a@b.c',
      date: '2026-01-01'
    }, { generateSummary: true });

    expect(analysis.summary).toContain('Project report: The project report is done');
    expect(analysis.categories).toContain('work');
    expect(analysis.keyPoints.length).toBeGreaterThan(0);
  });

  test('extracts action items as key points', async () => {
    const analysis = await analyzeEmail('e7', {
      subject: 'Tasks',
      body: 'Please send the report by Friday. Also review the pull request.',
      from: 'a@b.c',
      date: '2026-01-01'
    });
    expect(analysis.keyPoints.some((p) => p.toLowerCase().includes('send the report'))).toBe(true);
  });
});

describe('categorizeEmail', () => {
  test('urgent keyword trumps other categories via priority order', async () => {
    const result = await categorizeEmail('e1', { subject: 'URGENT: meeting today', body: 'report deadline', from: 'a@b.c' });
    expect(result.category).toBe('urgent');
  });

  test('no keyword match falls back to general', async () => {
    const result = await categorizeEmail('e2', { subject: 'hello world', body: 'lorem ipsum', from: 'a@b.c' });
    expect(result.category).toBe('general');
    expect(result.confidence).toBeLessThanOrEqual(0.4 + 1e-9);
  });

  test('a custom category is used when no built-in rule matches', async () => {
    const result = await categorizeEmail('e3', { subject: 'Q3 review deck', body: 'slides attached', from: 'a@b.c' }, ['review']);
    expect(result.category).toBe('review');
  });

  test('work emails get subcategories and confidence scales with keyword count', async () => {
    const weak = await categorizeEmail('e4', { subject: 'meeting', body: 'a', from: 'a@b.c' });
    expect(weak.category).toBe('work');
    expect(weak.confidence).toBe(0.6);

    // Work keywords only (no urgent/deadline triggers) so the category stays 'work'.
    const strong = await categorizeEmail('e5', { subject: 'meeting', body: 'project report invoice proposal contract', from: 'a@b.c' });
    expect(strong.category).toBe('work');
    expect(strong.confidence).toBe(0.9);
    expect(Array.isArray(strong.subcategories)).toBe(true);
    expect(strong.subcategories?.length).toBeGreaterThan(0);
  });
});

describe('generateDraftReply', () => {
  test('prefixes the subject with Re: and uses the requested tone template', async () => {
    const draft = await generateDraftReply('e1', { subject: 'Fwd: Standup notes', body: 'See attached notes.', from: 'a@b.c' }, { tone: 'professional' });
    expect(draft.subject).toBe('Re: Standup notes');
    expect(draft.body).toContain('Dear,');
    expect(draft.body).toContain('Best regards');
    expect(draft.tone).toBe('professional');
  });

  test('quotes the original body when includeQuotes is set', async () => {
    const draft = await generateDraftReply('e2', { subject: 'S', body: 'Original message body', from: 'a@b.c' }, { includeQuotes: true });
    expect(draft.body).toContain('-----Original Message-----');
    expect(draft.body).toContain('Original message body');
  });

  test('embeds instructions into the reply body', async () => {
    const draft = await generateDraftReply('e3', { subject: 'S', body: 'hi', from: 'a@b.c' }, { instructions: 'Please keep it short.' });
    expect(draft.body).toContain('Please keep it short.');
  });

  test('default tone is professional', async () => {
    const draft = await generateDraftReply('e4', { subject: 'S', body: 'hi', from: 'a@b.c' });
    expect(draft.tone).toBe('professional');
  });
});

describe('classifyEmailToFolder', () => {
  test('a known domain routes the email into the matching folder', async () => {
    initializeFolderRules();
    const result = await classifyEmailToFolder('e1', {
      subject: 'Your invoice is ready',
      body: 'invoice from our store',
      from: 'no-reply@paypal.com'
    }, ['Inbox', 'Finanzen', 'Arbeit', 'Spam']);

    expect(result.suggestedFolder).toBe('Finanzen');
    expect(result.reason).toContain('Known domain');
  });

  test('nothing matching lands in Inbox with a clear reason', async () => {
    initializeFolderRules();
    const result = await classifyEmailToFolder('e2', {
      subject: 'lorem ipsum',
      body: 'dolor sit amet',
      from: 'someone@example.org'
    }, ['Inbox', 'Finanzen', 'Arbeit']);

    expect(result.suggestedFolder).toBe('Inbox');
    expect(result.reason).toContain('No strong classification signals');
  });

  test('learned feedback for the sender boosts that folder', async () => {
    initializeFolderRules();
    learnFromFeedback('t1', { subject: 'Weekly sync about the thesis', body: 'see you friday', from: 'mentor@example.org' }, 'Privat');

    const result = await classifyEmailToFolder('e3', {
      subject: 'Re: Weekly thesis sync',   // different subject, same sender -> training match
      body: 'bring your notes',
      from: 'mentor@example.org'
    }, ['Inbox', 'Arbeit', 'Privat']);

    expect(result.suggestedFolder).toBe('Privat');
  });
});

describe('training data and auto-learned rules', () => {
  test('learnFromFeedback stores an entry and getTrainingData returns it', () => {
    initializeFolderRules();
    const before = getTrainingData().length;
    const result = learnFromFeedback('e1', { subject: 'A', body: 'B', from: 'x@y.com' }, 'Arbeit');
    expect(result).toEqual({ success: true, message: 'Training data added' });
    expect(getTrainingData().length).toBe(before + 1);
    expect(getTrainingData().at(-1)?.correctFolder).toBe('Arbeit');
  });

  test('importTrainingData seeds additional entries', () => {
    initializeFolderRules();
    const before = getTrainingData().length;
    importTrainingData([
      { emailContent: { subject: 'x', body: 'y', from: 'a@b.com' }, correctFolder: 'Finanzen', timestamp: '2026-01-01T00:00:00Z' }
    ]);
    expect(getTrainingData().length).toBe(before + 1);
  });

  test('three entries for a novel sender domain auto-create a folder rule', () => {
    initializeFolderRules();
    // Distinct senders, one shared domain: after >=3 entries a new rule is born.
    for (const [i, name] of ['a', 'b', 'c'].entries()) {
      learnFromFeedback(`f${i}`, { subject: `quarterly report ${i}`, body: 'numbers attached', from: `${name}@novelcorp.io` }, 'Sonderlauf');
    }

    const rule = getFolderRules().find((r) => r.folderName === 'Sonderlauf');
    expect(rule).toBeDefined();
    expect(rule?.domains).toContain('novelcorp.io');
  });
});
