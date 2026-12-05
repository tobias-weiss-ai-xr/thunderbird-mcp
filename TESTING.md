# Testing Guide

## Run Everything (including e2e)

The whole suite is self-contained — no MCP server, Thunderbird or extension
simulator needs to be running:

```bash
bun install
bun test
```

Expect: **51 pass / 0 fail** in ~5s.

It covers:
- unit tests for the reference service modules (email/calendar/contact)
- the no-mock contract (`tests/noMock.test.ts`): every tool fails with
  `Thunderbird extension not connected` when the bridge has no extension
- end-to-end round-trips (`tests/integration.test.ts`): the HTTP bridge is
  started in-process on an ephemeral port and a simulated extension answers
  the polled messages over real HTTP — the full loop
  `tool → bridge queue → extension poll/answer → tool result` runs without
  any external process
- tool registration/schema translation, send-modes, and extension
  `background.js` source-level regression checks

## Test Files

| File | What it verifies |
|------|------------------|
| `tests/emailService.test.ts` | reference `emailService` module vs mocked `browser.*` |
| `tests/calendarService.test.ts` | reference `calendarService` module |
| `tests/contactService.test.ts` | reference `contactService` module |
| `tests/mcpServer.test.ts` | side-effect-free module load, FastMCP tool translation |
| `tests/noMock.test.ts` | no-mock fallback contract, bridge hand-out-once, loopback bind |
| `tests/sendModes.test.ts` | send_email modes (`later/send/draft`), `buildSendDetails`, extension source checks |
| `tests/aiService.test.ts` | rule-based AI service (analysis, categorization, drafts, folder classification, training) |
| `tests/rulesEngine.test.ts` | automation rules (`applyRules`, upsert/delete with fs writes mocked) |
| `tests/toolsRegistration.test.ts` | every expected tool registered exactly once |
| `tests/integration.test.ts` | **e2e**: bridge endpoints + full tool round-trips with a simulated extension |

## Live e2e (optional, real processes)

If you want to see the external story end to end:

```bash
# Terminal 1 - MCP server with HTTP bridge
ENABLE_HTTP_SERVER=true bun run src/index.ts

# Terminal 2 - extension simulator
bun run scripts/simulate-extension.ts

# Verify the bridge sees the extension
curl http://localhost:8642/health   # thunderbirdConnected: true
```

`scripts/run-all-tests.ts` automates server + simulator startup for a manual
run of the full suite against a real server.

Note: `scripts/simulate-extension.ts` exits if the server is not yet listening
(no retry) — start the server first and give it a second.

## Common Issues

### Port 8642 already in use

```bash
ss -tlnp | grep 8642        # find the PID
kill -9 <PID>
```

Port 8642 is only used for the manual/live flow. The automated e2e suite uses
an ephemeral port and is immune to this.

### A test fails with a 5 s timeout ("Timeout waiting for Thunderbird response")

That comes from `communicateWithThunderbird` when a queued message is never
answered — only the manual live flow can hit this. In the automated suite an
unanswered message is always cleaned up by the test harness.
