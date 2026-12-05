# AGENTS.md

## OVERVIEW
Thunderbird MCP server providing email, calendar, contact, automation, and AI features (analysis, categorization, draft generation) through FastMCP framework with HTTP polling bridge to native Thunderbird extension.

## STRUCTURE
```
thunderbird-mcp-server/src/
├── index.ts              # Entry point: wires tool groups, bridge and server startup (< 200 lines)
├── tools/                # MCP tool definitions
│   ├── email.ts          # Email tools + pure send-mode/threading helpers (buildSendDetails)
│   ├── calendar.ts       # Calendar tools
│   ├── contacts.ts       # Contact tools
│   ├── automation.ts     # Automation rule tools
│   └── ai.ts             # AI analysis/categorization/draft-reply/sorting tools
├── bridge/
│   └── http.ts           # HTTP polling bridge + no-mock policy (queue, messages, server)
├── types/
│   ├── bridge.ts         # BridgeRequest, BridgeResponse, MessageId, ToolDefinition
│   └── thunderbird.d.ts  # Thunderbird WebExtension API types
├── modules/              # Business logic services (reference implementations for the extension)
│   ├── emailService.ts   # Email operations (fetch, send, delete, batch)
│   ├── calendarService.ts  # Calendar event management
│   └── contactService.ts  # Contact CRUD operations
└── utils/                # Shared utilities and helpers (rulesEngine, aiService, errors, logger)
```

## WHERE TO LOOK

| Module | Purpose | Key Functions |
|--------|---------|---------------|
| tools/*.ts | MCP tool definitions | emailTools, calendarTools, contactTools, automationTools, aiTools |
| bridge/http.ts | HTTP bridge + no-mock policy (Bridge class) | communicateWithThunderbird, startHTTPServer, Bridge, NOT_CONNECTED_ERROR |
| types/bridge.ts | Shared bridge/tool types | BridgeRequest, BridgeResponse, MessageId, ToolDefinition |
| emailService.ts | Email management | fetchEmails, sendEmail, deleteEmail, batch operations |
| calendarService.ts | Calendar management | fetchEvents, createEvent, deleteEvent |
| contactService.ts | Contact management | fetchContacts, createContact, deleteContact |
| utils/rulesEngine.ts | Automation logic | applyRules, upsertRule, deleteRule |
| utils/aiService.ts | AI analysis/sorting | analyzeEmail, categorizeEmail, generateDraftReply |

### AI-Powered Tools (src/tools/ai.ts)
| Tool | Purpose | Parameters |
|------|---------|------------|
| analyze_email | Extract insights, sentiment, entities | emailId, options (includeSentiment, extractEntities, generateSummary) |
| categorize_emails | Auto-label emails | emailIds, categories (optional) |
| generate_draft_reply | Create AI draft responses | emailId, tone, includeQuotes, instructions |

## CONVENTIONS

**Communication Pattern:** All MCP tools route through `communicateWithThunderbird()` (src/bridge/http.ts) which handles HTTP polling to the Thunderbird extension with a 5-second timeout.

**No Mock Policy:** There is deliberately NO mock fallback. If the extension is not connected, `communicateWithThunderbird()` throws and every tool returns `{ success: false, error: 'Thunderbird extension not connected' }`. An agent must report that to the user - never retry blindly or claim success for something that did not happen.

**Error Handling:** Consistent try/catch wrapper returning `{ success: boolean, error?: string }` format across all tools.

**Modular Design:** Business logic separated into service modules using Thunderbird WebExtension APIs (`browser.*`) - reference implementations; the MCP server talks to the extension via the HTTP bridge.

**Environment:** Bun runtime with TypeScript strict mode. HTTP server toggled via `ENABLE_HTTP_SERVER` environment variable for testing.

## ANTI-PATTERNS

**Never** call browser APIs directly from MCP server context - use `communicateWithThunderbird()` instead.
**Never** assume Thunderbird connection status - always handle both connected and disconnected states (no mock data).
**Always** use 5-second timeouts for HTTP requests with proper Promise cleanup.
**Never** resurrect mock response fallbacks - tests/noMock.test.ts guards against this.
**Avoid** direct imports of service modules from MCP tools - they're reference implementations for extension context only.
