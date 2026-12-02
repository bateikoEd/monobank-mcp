import type * as z from 'zod/v4';
import { toToolError } from '../errors.js';
import type { ClientInfoSource, RatesSource } from '../monobank/client.js';
import type { StatementSource } from '../monobank/statement-schema.js';

// D-07: the single chokepoint for tool errors. The SDK forwards a thrown message
// verbatim to the model, so every failure is mapped to static text here.

export interface ToolResult {
  [x: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export interface ToolDeps {
  token: string | undefined;
  logError: (message: string) => void;
  rates: RatesSource;
  clientInfo: ClientInfoSource;
  // The statement client seam (the same MonobankClient instance in production).
  statements: StatementSource;
  // The clock is injected so tests and the range planner never read the real time.
  now: () => number;
}

export interface ToolDef<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  // Method syntax on purpose: it makes ToolDef<SpecificSchema> assignable to ToolDef<z.ZodObject>.
  run(args: z.infer<S>, deps: ToolDeps): Promise<string> | string;
}

export function defineTool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

export function toToolHandler<S extends z.ZodObject>(
  def: ToolDef<S>,
  deps: ToolDeps,
): (args: unknown) => Promise<ToolResult> {
  // The SDK has already validated `args` against def.inputSchema before the handler runs.
  return async (args) => {
    try {
      const text = await def.run(args as z.infer<S>, deps);
      return { content: [{ type: 'text', text }] };
    } catch (err) {
      deps.logError(
        `tool ${def.name} failed: ${err instanceof Error ? err.name : 'non-error value'}`,
      );
      return { content: [{ type: 'text', text: toToolError(err) }], isError: true };
    }
  };
}
