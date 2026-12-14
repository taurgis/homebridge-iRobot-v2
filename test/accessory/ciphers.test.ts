import { describe, expect, it } from 'vitest';
import { initialCipherIndex, shouldTryDifferentCipher } from '../../src/accessory/ciphers';

describe('cipher choice', () => {
    it('starts j series robots on the second cipher and others on the first', () => {
        expect(initialCipherIndex({ model: 'j7', info: { sku: 'j715020' } })).toBe(1);
        expect(initialCipherIndex({ model: 'i7', info: { sku: 'i715020' } })).toBe(0);
        expect(initialCipherIndex({ model: 'j9' })).toBe(1);
    });

    it('tries another cipher after a TLS error or a rejected identifier only', () => {
        expect(shouldTryDifferentCipher(new Error('write EPROTO TLS alert'))).toBe(true);
        expect(shouldTryDifferentCipher(new Error('Connection refused: Identifier rejected'))).toBe(true);
        expect(shouldTryDifferentCipher(new Error('connect ECONNREFUSED'))).toBe(false);
    });
});
