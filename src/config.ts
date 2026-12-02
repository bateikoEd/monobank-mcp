import * as z from 'zod/v4';

// D-10: this module is the only place that reads the environment (src/index.ts
// just hands process.env to loadConfig).
const EnvSchema = z.object({
  MONOBANK_TOKEN: z.string().optional(),
  // Test-only override. Reserved slot: no module reads apiBaseUrl in Phase 1.
  MONOBANK_API_BASE_URL: z.url().optional(),
});

export interface Config {
  readonly token: string | undefined;
  readonly apiBaseUrl: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Unknown keys are stripped, so a full process.env never throws on unrelated variables.
  const parsed = EnvSchema.parse(env);
  const trimmed = parsed.MONOBANK_TOKEN?.trim();
  const token = trimmed === undefined || trimmed === '' ? undefined : trimmed;
  return Object.freeze({ token, apiBaseUrl: parsed.MONOBANK_API_BASE_URL });
}
