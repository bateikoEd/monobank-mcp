// Hand-written JSON-RPC helpers for the raw-stdout purity proof. The SDK client silently
// drops lines it cannot parse, so purity can only be proven with a raw child process.

export type JsonRpcMessage = Record<string, unknown> & { jsonrpc: '2.0' };

// Throws unless every stdout line is a JSON object with jsonrpc "2.0" and there are at least
// `minLines` of them, so the check cannot pass on empty or junk output.
export function assertStdoutIsJsonRpc(stdout: string, minLines: number): JsonRpcMessage[] {
  const lines = stdout.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length < minLines) {
    throw new Error(
      `expected at least ${String(minLines)} stdout lines, got ${String(lines.length)}`,
    );
  }
  return lines.map((line, index) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Error(`stdout line ${String(index)} is not JSON: ${line.slice(0, 80)}`);
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as { jsonrpc?: unknown }).jsonrpc !== '2.0'
    ) {
      throw new Error(
        `stdout line ${String(index)} is not a JSON-RPC 2.0 object: ${line.slice(0, 80)}`,
      );
    }
    return parsed as JsonRpcMessage;
  });
}

export function initializeRequest(id: number): object {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'raw-e2e', version: '0' },
    },
  };
}

export const INITIALIZED_NOTIFICATION: object = {
  jsonrpc: '2.0',
  method: 'notifications/initialized',
};

export function toolsListRequest(id: number): object {
  return { jsonrpc: '2.0', id, method: 'tools/list', params: {} };
}

export function toolsCallRequest(id: number, name: string, args: Record<string, unknown>): object {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } };
}
