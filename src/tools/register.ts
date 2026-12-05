import type { McpServer } from '@modelcontextprotocol/server';
import type * as z from 'zod/v4';
import { toToolHandler, type ToolDef, type ToolDeps } from './define-tool.js';

// SDK seam #3 (D-02). readOnlyHint is hard-wired so no tool can omit it (D-05).
export function registerTool(server: McpServer, def: ToolDef<z.ZodObject>, deps: ToolDeps): void {
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema: def.inputSchema,
      annotations: { readOnlyHint: true },
    },
    toToolHandler(def, deps),
  );
}
