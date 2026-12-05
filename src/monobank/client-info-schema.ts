import * as z from 'zod/v4';
import { MalformedResponseError } from '../errors.js';

// D-15, D-16, locked resolution 2: only `accounts` and `jars` are read, and only the fields below
// survive. z.object strips unknown keys, so sendId, maskedPan, iban and every top-level field
// other than accounts and jars (clientId, name, webHookUrl, permissions and the accountant's
// managedClients with their TIN) never enter ClientInfo. TOOL-02's "masked sensitive fields" is
// met by omission, which is stricter (F-11).

// Safe integers only: a float, a string or a value beyond 2^53 fails the entry, so precision can
// never be lost silently.
const minor = z.int();
const currencyCode = z.int().min(0).max(9999);
// An opaque id can never carry markup or instructions into the output.
const opaqueId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const AccountSchema = z.object({
  id: opaqueId,
  balance: minor,
  creditLimit: z.int().min(0).optional(),
  currencyCode,
  // Strings, not enums: the sets may grow, and they are sanitised before output.
  type: z.string().optional(),
  cashbackType: z.string().optional(),
});

export const JarSchema = z.object({
  id: opaqueId,
  balance: minor,
  currencyCode,
  title: z.string().optional(),
  description: z.string().optional(),
  goal: z.int().min(0).optional(),
});

export type Account = z.infer<typeof AccountSchema>;
export type Jar = z.infer<typeof JarSchema>;

export interface ClientInfo {
  readonly accounts: readonly Account[];
  readonly jars: readonly Jar[];
  // Entries that failed validation. A dropped account can understate totals, so it is surfaced.
  readonly dropped: number;
}

function isPlainObject(value: unknown): value is { accounts?: unknown; jars?: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseItems<S extends z.ZodType>(
  items: readonly unknown[],
  schema: S,
): { readonly kept: z.infer<S>[]; readonly dropped: number } {
  const kept: z.infer<S>[] = [];
  let dropped = 0;
  for (const item of items) {
    const parsed = schema.safeParse(item);
    if (parsed.success) kept.push(parsed.data);
    else dropped += 1;
  }
  return { kept, dropped };
}

// Never puts item contents in a message: MalformedResponseError carries a constant text.
export function parseClientInfo(input: unknown): ClientInfo {
  if (!isPlainObject(input)) throw new MalformedResponseError();
  const rawAccounts = input.accounts;
  if (!Array.isArray(rawAccounts)) throw new MalformedResponseError();
  const rawJars = input.jars;
  if (rawJars !== undefined && !Array.isArray(rawJars)) throw new MalformedResponseError();
  const accounts = parseItems(rawAccounts as unknown[], AccountSchema);
  const jars = parseItems((rawJars ?? []) as unknown[], JarSchema);
  return {
    accounts: accounts.kept,
    jars: jars.kept,
    dropped: accounts.dropped + jars.dropped,
  };
}
