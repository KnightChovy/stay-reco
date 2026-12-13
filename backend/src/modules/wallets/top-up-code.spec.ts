import { accountIdRange, topUpContentFor, topUpKeyOf } from './top-up-code';

describe('top-up code', () => {
  const accountId = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

  it('is NAP and the first 12 hex characters of the account, upper case', () => {
    expect(topUpContentFor(accountId)).toBe('NAP1A2B3C4D5E6F');
  });

  it('is found in the content whatever the bank adds around it', () => {
    for (const content of [
      'NAP1A2B3C4D5E6F',
      'nap1a2b3c4d5e6f',
      'MBVCB.123456.NAP 1A2B3C4D5E6F.CT tu 0123',
      'NAP-1A2B3C4D5E6F chuyen tien',
    ]) {
      expect(topUpKeyOf({ content })).toBe('1a2b3c4d5e6f');
    }
    expect(topUpKeyOf({ code: 'NAP1A2B3C4D5E6F', content: null })).toBe(
      '1a2b3c4d5e6f',
    );
  });

  it('needs exactly 12 hex characters after NAP', () => {
    expect(topUpKeyOf({ content: 'NAP1A2B3C4D5E' })).toBeNull();
    expect(topUpKeyOf({ content: 'NAP1A2B3C4D5E6F7' })).toBeNull();
    expect(topUpKeyOf({ content: 'NAP1A2B3C4D5EXY' })).toBeNull();
    expect(topUpKeyOf({ content: null })).toBeNull();
  });

  it('covers every account id that starts with the key', () => {
    const range = accountIdRange('1a2b3c4d5e6f');
    expect(accountId >= range.gte && accountId <= range.lte).toBe(true);
    expect('1a2b3c4d-5e70-0000-0000-000000000000' > range.lte).toBe(true);
  });
});
