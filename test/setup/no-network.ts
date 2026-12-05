import { vi } from 'vitest';

// TEST-01, T-02-17: no unit test may reach the network. Tests inject createFetchStub instead; any
// code that falls back to the global fetch fails loudly here rather than calling api.monobank.ua.
vi.stubGlobal('fetch', () =>
  Promise.reject(
    new Error('Network access is disabled in tests (TEST-01). Inject a fetch stub instead.'),
  ),
);
