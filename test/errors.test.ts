import { describe, expect, it } from 'vitest';
import { describeError, ERROR_SMART_MAP } from '../src/errors';

describe('error table', () => {
    it('describes known and unknown codes', () => {
        expect(describeError(ERROR_SMART_MAP)).toBe('Smart map problem');
        expect(describeError(36)).toBe('Bin full');
        expect(describeError(99999)).toBe('Unknown error 99999');
    });
});
