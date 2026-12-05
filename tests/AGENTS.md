# AGENTS.md

## OVERVIEW
Test suite for the Thunderbird MCP server using Bun test (`bun:test`) with
mocked `browser.*` globals for the reference service modules and self-contained
end-to-end tests over the real HTTP bridge.

## STRUCTURE
```
tests/
├── emailService.test.ts      # mail service unit tests (mock browser.*)
├── calendarService.test.ts   # calendar service unit tests
├── contactService.test.ts    # contact service unit tests
├── mcpServer.test.ts         # module loading + FastMCP tool translation
├── noMock.test.ts            # no-mock fallback contract + bridge behaviour
├── sendModes.test.ts         # send_email modes/buildSendDetails + extension source checks
├── toolsRegistration.test.ts # every expected tool registered exactly once
├── integration.test.ts       # e2e: bridge endpoints + full tool round-trips
├── aiService.test.ts         # rule-based AI service unit tests
└── rulesEngine.test.ts       # automation rule engine unit tests (writes mocked)
```

## CONVENTIONS

**Framework:** Bun's `@bun:test` (describe/test/expect). Do **not** use
`@jest/globals` — the jest package is not installed.

**Mocking pattern:** `globalThis.browser` is stubbed in `beforeEach` with plain
objects/mock fns (`mock()` from `bun:test` or bun's global `jest.fn` compat
alias) for the reference service modules.

**e2e pattern (integration.test.ts):** the bridge is started in-process via
`startHTTPServer(0)` (ephemeral port) and a helper acts as the extension:
poll `GET /api/messages` → `POST /api/messages/{id}` with the response. Full
tool handlers are driven via `getTool(name).handler(...)` from `src/index`.
This is deterministic and needs no external server — keep it that way.

**State:** the bridge keeps module-level state (connected flag, queue). Tests
inside a file share it and must manage it (announce connected in `beforeEach`,
stop the server in `afterAll`).

## ANTI-PATTERNS

**Never** test real Thunderbird APIs directly — always mock `browser.*`.
**Never** require an externally running server on a fixed port from the
automated suite — that made the old integration tests flaky.
**Never** mix `@jest/globals` with `bun:test`.
**Avoid** sleeps to wait for async code — prefer polling loops with short
interval + deadline (see `answerQueued` in integration.test.ts).
