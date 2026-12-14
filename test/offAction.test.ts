import { describe, expect, it } from 'vitest';
import { parseOffAction } from '../src/offAction';

describe('off action', () => {
    it('splits the setting into a first and a second command', () => {
        expect(parseOffAction('stop:find')).toEqual({ first: 'stop', second: 'find' });
    });

    it('has no second command when the setting ends in none', () => {
        expect(parseOffAction('pause:none')).toEqual({ first: 'pause', second: undefined });
        expect(parseOffAction('stop:none')).toEqual({ first: 'stop', second: undefined });
    });

    it('falls back to pause and dock for a missing or unknown value', () => {
        const fallback = { first: 'pause', second: 'dock' };

        expect(parseOffAction(undefined)).toEqual(fallback);
        expect(parseOffAction('explode:dock')).toEqual(fallback);
        expect(parseOffAction('pause')).toEqual(fallback);
    });
});
