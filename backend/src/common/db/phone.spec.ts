import { phoneQuery } from './phone';

describe('phoneQuery', () => {
  it('drops the country prefix or the trunk 0 so every stored form matches', () => {
    expect(phoneQuery('0905123456')).toBe('905123456');
    expect(phoneQuery('+84905123456')).toBe('905123456');
    expect(phoneQuery('84905123456')).toBe('905123456');
    expect(phoneQuery('905123456')).toBe('905123456');
  });

  it('ignores spaces, dashes, dots and brackets', () => {
    expect(phoneQuery(' 0905 123 456 ')).toBe('905123456');
    expect(phoneQuery('+84 (905) 123-456')).toBe('905123456');
    expect(phoneQuery('090.512.3456')).toBe('905123456');
  });

  it('takes the last digits a guest reads out, from 4 digits', () => {
    expect(phoneQuery('3456')).toBe('3456');
    expect(phoneQuery('123456')).toBe('123456');
    // a short number keeps its leading 0: it may be the start of a stored number
    expect(phoneQuery('0905')).toBe('0905');
  });

  it('is not a phone search for text, codes, short numbers or nothing', () => {
    expect(phoneQuery('Nguyen Van A')).toBeNull();
    expect(phoneQuery('SR-251201-AB12')).toBeNull();
    expect(phoneQuery('123')).toBeNull();
    expect(phoneQuery('09a5123456')).toBeNull();
    expect(phoneQuery('')).toBeNull();
    expect(phoneQuery(undefined)).toBeNull();
  });
});
