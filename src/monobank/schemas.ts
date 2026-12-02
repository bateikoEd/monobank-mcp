import * as z from 'zod/v4';
import { MalformedResponseError } from '../errors.js';

// D-09, research Pitfalls 7-9: every accepted field is a bounded number and unknown keys are
// stripped, so no upstream string can reach the output text. The official spec marks no rate
// field as required, so at least one of the three must be present instead.
// D-23: bounded so the exact-decimal arithmetic and printing stay sane. The live feed ranges from
// 0.0005 to 147.0961 (2026-12-02), and nothing inside these bounds prints in exponent form.
// An entry outside them is dropped and counted like any other invalid entry.
const rate = z.number().min(0.000001).max(1_000_000);

export const RateEntrySchema = z
  .object({
    currencyCodeA: z.int().min(0).max(9999),
    currencyCodeB: z.int().min(0).max(9999),
    // Year 2100 as the cap, so a later toISOString() can never throw a RangeError.
    date: z.int().min(0).max(4_102_444_800),
    rateBuy: rate.optional(),
    rateSell: rate.optional(),
    rateCross: rate.optional(),
  })
  .refine(
    (entry) =>
      entry.rateBuy !== undefined || entry.rateSell !== undefined || entry.rateCross !== undefined,
  );

export type Rate = z.infer<typeof RateEntrySchema>;

export interface ParsedRates {
  readonly rates: Rate[];
  readonly dropped: number;
}

// Throws MalformedResponseError for a non-array, an empty array or an array with no valid entry.
// Entry contents never appear in any message.
export function parseRates(input: unknown): ParsedRates {
  if (!Array.isArray(input) || input.length === 0) throw new MalformedResponseError();
  const rates: Rate[] = [];
  let dropped = 0;
  for (const entry of input as unknown[]) {
    const parsed = RateEntrySchema.safeParse(entry);
    if (parsed.success) rates.push(parsed.data);
    else dropped += 1;
  }
  if (rates.length === 0) throw new MalformedResponseError();
  return { rates, dropped };
}
