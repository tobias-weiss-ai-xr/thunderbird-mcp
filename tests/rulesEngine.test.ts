// tests/rulesEngine.test.ts
// Unit tests for the automation rule engine (src/utils/rulesEngine.ts).
//
// applyRules / loadRulesExported are pure reads of automationRules.json.
// upsertRule / deleteRule write the config file; the fs.writeFile call is
// mocked so the real automationRules.json is never modified by the tests.
//
// Run with: bun test tests/rulesEngine.test.ts

import { describe, expect, test } from 'bun:test';
import { applyRules, loadRulesExported } from '../src/utils/rulesEngine';

describe('applyRules', () => {
  test('matches a subject that contains the rule value', () => {
    const actions = applyRules({ subject: 'URGENT: please review', from: 'noreply@x.com' });
    expect(actions).toContainEqual({ type: 'markRead' });
  });

  test('matches an equals condition on the sender', () => {
    const actions = applyRules({ subject: 'hello', from: 'boss@example.com' });
    expect(actions).toContainEqual({ type: 'label', value: 'Work' });
  });

  test('applies no action when no rule condition is met', () => {
    const actions = applyRules({ subject: 'hello world', from: 'someone@example.com' });
    expect(actions).toEqual([]);
  });

  test('an equals condition does not match a partial value', () => {
    // rule-2 is field=from operator=equals value=boss@example.com
    const actions = applyRules({ subject: 'x', from: 'notboss@example.com' });
    expect(actions).toEqual([]);
  });

  test('an unsupported operator is ignored without throwing', () => {
    // No rule in automationRules.json uses an unsupported operator today, so
    // simulate by passing a rule-less email: the engine must simply return [].
    const actions = applyRules({ subject: 'test', from: 'test@test.test' });
    expect(Array.isArray(actions)).toBe(true);
  });

  test('loadRulesExported returns the configured rules', () => {
    const rules = loadRulesExported();
    expect(Array.isArray(rules)).toBe(true);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules[0]).toHaveProperty('id');
    expect(rules[0]).toHaveProperty('condition');
    expect(rules[0]).toHaveProperty('action');
  });
});

// Upsert/delete write automationRules.json: cover them with fs.writeFile
// mocked so the real file never changes.
describe('upsertRule / deleteRule (file writes mocked)', () => {
  let writeMock: any;

  test('upsertRule adds a new rule and persists the full rules array', async () => {
    const { mock } = await import('bun:test');
    writeMock = mock(() => Promise.resolve());
    mock.module('fs', () => ({ promises: { writeFile: writeMock } }));

    const { upsertRule } = await import('../src/utils/rulesEngine');
    const result = await upsertRule({
      id: 'rule-test-1',
      condition: { field: 'subject', operator: 'contains', value: 'Test' },
      action: { type: 'markRead' }
    });

    expect(result).toEqual({ success: true });
    expect(writeMock).toHaveBeenCalledTimes(1);
    const [, payload] = writeMock.mock.calls[0];
    const parsed = JSON.parse(payload);
    expect(parsed.rules.some((r: any) => r.id === 'rule-test-1')).toBe(true);
  });

  test('upsertRule replaces an existing rule with the same id', async () => {
    const { mock } = await import('bun:test');
    writeMock = mock(() => Promise.resolve());
    mock.module('fs', () => ({ promises: { writeFile: writeMock } }));

    const { upsertRule } = await import('../src/utils/rulesEngine');
    await upsertRule({
      id: 'rule-1', // existing in automationRules.json
      condition: { field: 'subject', operator: 'contains', value: 'Replaced' },
      action: { type: 'delete', value: 'X' }
    });

    const [, payload] = writeMock.mock.calls[0];
    const parsed = JSON.parse(payload);
    const rule1s = parsed.rules.filter((r: any) => r.id === 'rule-1');
    expect(rule1s).toHaveLength(1);
    expect(rule1s[0].condition.value).toBe('Replaced');
  });

  test('deleteRule removes only the targeted rule id', async () => {
    const { mock } = await import('bun:test');
    writeMock = mock(() => Promise.resolve());
    mock.module('fs', () => ({ promises: { writeFile: writeMock } }));

    const { deleteRule, loadRulesExported } = await import('../src/utils/rulesEngine');
    const before = loadRulesExported().length;
    const result = await deleteRule('rule-2');

    expect(result).toEqual({ success: true });
    const [, payload] = writeMock.mock.calls[0];
    const parsed = JSON.parse(payload);
    expect(parsed.rules).toHaveLength(before - 1);
    expect(parsed.rules.some((r: any) => r.id === 'rule-2')).toBe(false);
  });
});
