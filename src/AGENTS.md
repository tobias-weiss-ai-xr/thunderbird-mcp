# thunderbird-mcp-server/src/

## OVERVIEW
Core MCP server implementation split into focused modules: FastMCP tool groups (src/tools/*), the no-mock HTTP polling bridge (src/bridge/http.ts), shared types (src/types/bridge.ts), a modular service layer (src/modules), and AI-powered email analysis, categorization, and draft generation.

## STRUCTURE
```
src/
├── index.ts              # Entry point: wires tool groups, bridge and server startup (< 200 lines)
├── tools/                # MCP tool definitions
│   ├── email.ts          # Email tools + buildSendDetails (send modes later|send|draft)
│   ├── calendar.ts       # Calendar tools
│   ├── contacts.ts       # Contact tools
│   ├── automation.ts     # Automation rule tools
│   └── ai.ts             # AI analysis/categorization/draft/sorting tools
├── bridge/
│   └── http.ts           # HTTP polling bridge: startHTTPServer, messageQueue, pendingRequests,
│                         #   thunderbirdConnected, communicateWithThunderbird, sendToThunderbirdHTTP
├── types/
│   ├── bridge.ts         # BridgeRequest, BridgeResponse, MessageId, ToolDefinition
│   └── thunderbird.d.ts  # Thunderbird WebExtension API types
├── modules/              # Business logic services (email, calendar, contact) - reference impls
├── utils/                # Shared utilities
│   ├── errors.ts         # Error types and handlers
│   ├── logger.ts         # Logging utility for HTTP bridge
│   ├── rulesEngine.ts    # Automation rule evaluation
│   └── aiService.ts      # AI service (rule-based + web API integration)
```

## WHERE TO LOOK

| File | Purpose | Key Functions |
|------|---------|---------------|
| index.ts | Entry point / registry | getTool, getTools, addTool |
| tools/email.ts | Email tools + mode helpers | emailTools, buildSendDetails |
| tools/calendar.ts | Calendar tools | calendarTools |
| tools/contacts.ts | Contact tools | contactTools |
| tools/automation.ts | Automation tools | automationTools |
| tools/ai.ts | AI tools | aiTools |
| bridge/http.ts | HTTP bridge + no-mock policy | communicateWithThunderbird, startHTTPServer, sendToThunderbirdHTTP, NOT_CONNECTED_ERROR |
| types/bridge.ts | Shared types | BridgeRequest, BridgeResponse, MessageId, ToolDefinition |
| modules/emailService.ts | Email operations (extension) | fetchEmails, sendEmail, deleteEmail, batch operations |
| modules/calendarService.ts | Calendar management | fetchEvents, createEvent, deleteEvent |
| modules/contactService.ts | Contact operations | fetchContacts, createContact, deleteContact |
| utils/errors.ts | Error types | ThunderbirdError, extension error factories |
| utils/logger.ts | Logging utility | logMessage for HTTP bridge debugging |
| utils/rulesEngine.ts | Automation rules | applyRules, upsertRule, deleteRule |
| utils/aiService.ts | AI features | analyzeEmail, categorizeEmail, generateDraftReply |
| types/thunderbird.d.ts | Thunderbird API types | Thunderbird API interfaces |

## CONVENTIONS

**Communication:** All MCP tools use `communicateWithThunderbird()` (src/bridge/http.ts), which queues messages via the HTTP bridge and handles the 5-second timeout.

**No Mock Policy:** There is NO mock fallback anywhere. When the extension is not connected, `communicateWithThunderbird()` throws `'Thunderbird extension not connected'` and every tool returns `{ success: false, error }`. Never reintroduce fabricated data.

**Tool Registry:** index.ts keeps a local registry (`getTool`/`getTools`) so tests can call handlers directly without the MCP protocol layer.

**AI Integration:** Email analysis, categorization, and draft generation use `utils/aiService.ts` with pluggable backends (rule-based default, extensible to web APIs).

**HTTP Bridge (src/bridge/http.ts):** Runs on port 8642 (default), handles /api/messages polling, POST responses, extension status announcements.

**Module Services:** Functions in modules/ use `browser.*` APIs - these FAIL if called directly from MCP server. They're reference implementations for the extension.

**Error Handling:** All MCP tool handlers use try/catch returning `{ success: boolean, error?: string }`.

**AI Configuration:** Environment-driven via `.env.example`: AI_PROVIDER, AI_API_KEY, AI_MODEL, AI_ENDPOINT. Default: rule-based (free, no dependencies).

## ANTI-PATTERNS

**NEVER** call browser APIs directly from MCP server - use `communicateWithThunderbird()` which handles the HTTP bridge.

**NEVER** assume Thunderbird is connected - always handle both connected and disconnected states via the bridge; no mock data.

**NEVER** import service modules directly in MCP tools - they require Thunderbird extension context.

**ALWAYS** use 5-second timeout for HTTP requests (implemented in `sendToThunderbirdHTTP`).

**NEVER** reintroduce mock response fallbacks - tests/noMock.test.ts guards against this.
