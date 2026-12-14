import { describe, expect, it } from 'vitest';
import { hasManualSettings, modelFromSku, supportsRoomCleaning } from '../../src/discovery/robotModel';

describe('modelFromSku', () => {
    it('keeps the model name of newer series', () => {
        expect(modelFromSku('c955020')).toBe('c9');
        expect(modelFromSku('m613020')).toBe('m6');
        expect(modelFromSku('j755020')).toBe('j7');
    });

    it('drops the R and the version of older robots', () => {
        expect(modelFromSku('R690020')).toBe('690');
    });

    it('returns an unknown sku as it is', () => {
        expect(modelFromSku('abc')).toBe('abc');
        expect(modelFromSku('')).toBe('');
    });
});

describe('supportsRoomCleaning', () => {
    it('uses the capabilities the robot reports before the model number', () => {
        expect(supportsRoomCleaning('c9', { maps: 1 })).toBe(true);
        expect(supportsRoomCleaning('i7', { maps: 0 })).toBe(false);
    });

    it('falls back to the model number without a `maps` key', () => {
        expect(supportsRoomCleaning('i7', { pose: 1 })).toBe(true);
        expect(supportsRoomCleaning('i7')).toBe(true);
        expect(supportsRoomCleaning('i2')).toBe(false);
        expect(supportsRoomCleaning('s5')).toBe(true);
        expect(supportsRoomCleaning('s4')).toBe(false);
        expect(supportsRoomCleaning('m6')).toBe(true);
        expect(supportsRoomCleaning('980')).toBe(false);
    });
});

describe('hasManualSettings', () => {
    it('needs autoConfig off, an address and a model', () => {
        expect(hasManualSettings({ autoConfig: false, ip: '1.2.3.4', model: 'i7' })).toBe(true);
        expect(hasManualSettings({ autoConfig: false, ip: '1.2.3.4', info: { sku: 'i715020', sw: '' } })).toBe(true);
        expect(hasManualSettings({ autoConfig: false, model: 'i7' })).toBe(false);
        expect(hasManualSettings({ autoConfig: true, ip: '1.2.3.4', model: 'i7' })).toBe(false);
    });
});
