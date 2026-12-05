// src/tools/contacts.ts
// Contact tool definitions for the Thunderbird MCP server.

import { communicateWithThunderbird } from '../bridge/http.ts';
import type { ToolDefinition } from '../types/bridge.ts';

export const contactTools: ToolDefinition[] = [
  {
    name: 'fetch_contacts',
    description: 'Fetch contacts from Thunderbird',
    parameters: {
      addressBookId: {
        type: 'string',
        description: 'Optional: specific address book ID',
        required: false
      },
      search: {
        type: 'string',
        description: 'Optional: search term to filter contacts',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'fetchContacts',
          ...params
        });
        // An extension error must stay an error, not become an empty contact list.
        if (result.success === false) return result;
        return {
          success: true,
          contacts: result.contacts || []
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
    name: 'create_contact',
    description: 'Create a new contact',
    parameters: {
      name: {
        type: 'string',
        description: 'Contact name',
        required: true
      },
      email: {
        type: 'string',
        description: 'Contact email address',
        required: true
      },
      phone: {
        type: 'string',
        description: 'Optional: contact phone number',
        required: false
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'createContact',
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
    name: 'delete_contact',
    description: 'Delete a contact',
    parameters: {
      contactId: {
        type: 'string',
        description: 'ID of the contact to delete',
        required: true
      }
    },
    handler: async (params) => {
      try {
        const result = await communicateWithThunderbird({
          action: 'deleteContact',
          contactId: params.contactId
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
