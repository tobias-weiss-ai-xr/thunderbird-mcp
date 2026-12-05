// src/tools/calendar.ts
// Calendar tool definitions for the Thunderbird MCP server.

import { communicateWithThunderbird } from '../bridge/http.ts';
import type { ToolDefinition } from '../types/bridge.ts';

export const calendarTools: ToolDefinition[] = [
  {
    name: 'fetch_events',
    description: 'Fetch calendar events from Thunderbird',
    parameters: {
      calendarId: {
        type: 'string',
        description: 'Optional: specific calendar ID to fetch from',
        required: false
      },
      startDate: {
        type: 'string',
        description: 'Optional: start date filter (ISO format)',
        required: false
      },
      endDate: {
        type: 'string',
        description: 'Optional: end date filter (ISO format)',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'fetchEvents',
          ...params
        });
        // An extension error must stay an error, not become an empty event list.
        if (result.success === false) return result;
        return {
          success: true,
          events: result.events || []
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'create_event',
    description: 'Create a new calendar event',
    parameters: {
      title: {
        type: 'string',
        description: 'Event title',
        required: true
      },
      start: {
        type: 'string',
        description: 'Event start time (ISO format)',
        required: true
      },
      end: {
        type: 'string',
        description: 'Event end time (ISO format)',
        required: true
      },
      location: {
        type: 'string',
        description: 'Optional: event location',
        required: false
      },
      description: {
        type: 'string',
        description: 'Optional: event description',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'createEvent',
          ...params
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  },
  {
    name: 'delete_event',
    description: 'Delete a calendar event',
    parameters: {
      eventId: {
        type: 'string',
        description: 'ID of the event to delete',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'deleteEvent',
          eventId: params.eventId
        });
        return result;
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        };
      }
    }
  }
];
