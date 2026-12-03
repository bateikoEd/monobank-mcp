import { describe, expect, it } from 'vitest';
import { TOOLS } from '../matrix/cells.js';
import { readExpectedTools } from '../matrix/expected-tools.js';
import { childEnv } from '../helpers/child-env.js';
import {
  INITIALIZED_NOTIFICATION,
  assertStdoutIsJsonRpc,
  initializeRequest,
  toolsListRequest,
} from '../helpers/json-rpc.js';
import { runRawSession } from '../helpers/spawn.js';

// D-08: the built server lists exactly the tools in test/matrix/expected-tools.json. No token is
// set, so nothing secret exists in the child and no request can leave the machine.
describe('expected tools', () => {
  it('lists exactly the tools in expected-tools.json', async () => {
    const { stdout } = await runRawSession({
      env: childEnv({}),
      messages: [initializeRequest(1), INITIALIZED_NOTIFICATION, toolsListRequest(2)],
      waitForIds: [1, 2],
    });
    const messages = assertStdoutIsJsonRpc(stdout, 2);
    const reply = messages.find((m) => m.id === 2);
    const tools = (reply?.result as { tools?: { name: string }[] } | undefined)?.tools;
    expect(tools).toBeDefined();
    const live = (tools ?? []).map((tool) => tool.name).sort();
    expect(live).toEqual([...readExpectedTools()].sort());
    expect(live).toHaveLength(4);
  });

  it('matches the matrix TOOLS tuple', () => {
    expect([...readExpectedTools()].sort()).toEqual([...TOOLS].sort());
  });
});
