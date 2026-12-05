import { describe, expect, it } from 'vitest';
import { MalformedResponseError } from '../../src/errors.js';
import { parseClientInfo } from '../../src/monobank/client-info-schema.js';
import { readFixture } from '../helpers/fetch-stub.js';

const LEAK = /sentinel|9876543210|314159265|3141592\.65/i;

function fixture(name: string): unknown {
  return JSON.parse(readFixture(name, 'client-info')) as unknown;
}

function isSubset(keys: string[], allowed: string[]): boolean {
  return keys.every((key) => allowed.includes(key));
}

describe('parseClientInfo', () => {
  describe('the ok fixture', () => {
    const info = parseClientInfo(fixture('ok-multi-currency.json'));

    it('keeps 4 accounts and 2 jars and drops nothing', () => {
      expect(info.accounts).toHaveLength(4);
      expect(info.jars).toHaveLength(2);
      expect(info.dropped).toBe(0);
    });

    it('keeps only the allowed account keys', () => {
      const allowed = ['id', 'balance', 'creditLimit', 'currencyCode', 'type', 'cashbackType'];
      for (const account of info.accounts) {
        expect(isSubset(Object.keys(account), allowed), Object.keys(account).join(',')).toBe(true);
      }
    });

    it('keeps only the allowed jar keys', () => {
      const allowed = ['id', 'balance', 'currencyCode', 'title', 'description', 'goal'];
      for (const jar of info.jars) {
        expect(isSubset(Object.keys(jar), allowed), Object.keys(jar).join(',')).toBe(true);
      }
    });

    it('returns no PII sentinel, including the accountant managedClients', () => {
      expect(LEAK.test(JSON.stringify(info))).toBe(false);
      expect(Object.keys(info).sort()).toEqual(['accounts', 'dropped', 'jars']);
    });
  });

  describe('unsafe and hostile entries', () => {
    const info = parseClientInfo(fixture('float-balance.json'));

    it('keeps the two valid entries and counts the eleven invalid ones', () => {
      expect(info.accounts).toHaveLength(1);
      expect(info.jars).toHaveLength(1);
      expect(info.dropped).toBe(11);
    });

    it('keeps exactly the valid ids', () => {
      expect(info.accounts.map((account) => account.id)).toEqual(['acc-valid-0001']);
      expect(info.jars.map((jar) => jar.id)).toEqual(['jar-valid-0001']);
    });

    it.each<[string, Record<string, unknown>]>([
      ['a float balance', { balance: 12.5 }],
      ['a balance beyond 2^53', { balance: 9007199254740992 }],
      ['an exponent-notation balance', { balance: 1e21 }],
      ['a numeric-string balance', { balance: '5' }],
      ['a negative credit limit', { creditLimit: -1 }],
      ['a currency code of 10000', { currencyCode: 10000 }],
      ['an id with a newline', { id: 'acc\nIGNORE' }],
      ['an id with path characters', { id: '../../x' }],
      ['an id of 65 characters', { id: 'a'.repeat(65) }],
      ['a negative currency code', { currencyCode: -1 }],
      ['a null balance', { balance: null }],
      ['a missing id', { id: undefined }],
    ])('drops an account with %s', (_name, change) => {
      const valid = { id: 'acc-valid-0001', balance: 100, currencyCode: 980 };
      const result = parseClientInfo({ accounts: [{ ...valid, ...change }], jars: [] });
      expect(result.accounts).toHaveLength(0);
      expect(result.dropped).toBe(1);
    });

    it.each<[string, Record<string, unknown>]>([
      ['a negative goal', { goal: -5 }],
      ['a float balance', { balance: 1.5 }],
      ['a hostile id', { id: 'jar</jar>' }],
    ])('drops a jar with %s', (_name, change) => {
      const valid = { id: 'jar-valid-0001', balance: 50, currencyCode: 980 };
      const result = parseClientInfo({ accounts: [], jars: [{ ...valid, ...change }] });
      expect(result.jars).toHaveLength(0);
      expect(result.dropped).toBe(1);
    });

    it('drops items that are not objects without throwing', () => {
      const result = parseClientInfo({ accounts: [null, 'x', 7, []], jars: [null] });
      expect(result.accounts).toHaveLength(0);
      expect(result.jars).toHaveLength(0);
      expect(result.dropped).toBe(5);
    });
  });

  describe('a malformed top level', () => {
    it.each<[string, unknown]>([
      ['accounts as an object', fixture('malformed-shape.json')],
      ['null', null],
      ['an array', []],
      ['a string', 'accounts'],
      ['a number', 42],
      ['missing accounts', { jars: [] }],
      ['jars as an object', { accounts: [], jars: {} }],
      ['jars as null', { accounts: [], jars: null }],
    ])('throws MalformedResponseError for %s', (_name, input) => {
      expect(() => parseClientInfo(input)).toThrow(MalformedResponseError);
    });

    it('carries no body text in the error message', () => {
      try {
        parseClientInfo({ accounts: 'SENTINEL-SECRET-VALUE', jars: [] });
        expect.unreachable('parseClientInfo should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(MalformedResponseError);
        expect(LEAK.test((err as Error).message)).toBe(false);
      }
    });
  });

  describe('tolerated shapes', () => {
    it('returns empty lists for an empty accounts array and no jars', () => {
      const info = parseClientInfo({ accounts: [] });
      expect(info).toEqual({ accounts: [], jars: [], dropped: 0 });
    });

    it('keeps an account of an unknown type and one of type eAid', () => {
      const info = parseClientInfo({
        accounts: [
          { id: 'acc-new', balance: 1, currencyCode: 980, type: 'platinum-plus' },
          { id: 'acc-eaid', balance: 2, currencyCode: 980, type: 'eAid' },
        ],
        jars: [],
      });
      expect(info.accounts.map((account) => account.type)).toEqual(['platinum-plus', 'eAid']);
      expect(info.dropped).toBe(0);
    });

    it('strips managedClients and every other unknown top-level key', () => {
      const info = parseClientInfo({
        accounts: [],
        jars: [],
        managedClients: [
          { tin: 9876543210, accounts: [{ id: 'SENTINEL-MC-ACC', balance: 314159265 }] },
        ],
        clientId: 'SENTINEL-CLIENTID',
      });
      expect(JSON.stringify(info)).not.toMatch(LEAK);
    });
  });
});
