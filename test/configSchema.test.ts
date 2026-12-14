import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const pluginSchema = JSON.parse(readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'));

// Homebridge's UI validates the config against this schema with Ajv; an invalid schema shows
// "config validation failed" next to the save button (issue #51).
describe('config.schema.json', () => {
    const ajv = new Ajv({ strict: false });

    addFormats(ajv);

    it('is a valid JSON schema', () => {
        expect(ajv.validateSchema(pluginSchema.schema)).toBe(true);
    });

    it('does not use draft-3 boolean "required" flags', () => {
        const offenders: string[] = [];
        const walk = (node: unknown, path: string) => {
            if (node && typeof node === 'object') {
                for (const [key, value] of Object.entries(node)) {
                    if (key === 'required' && typeof value === 'boolean') {
                        offenders.push(path);
                    }
                    walk(value, `${path}/${key}`);
                }
            }
        };

        walk(pluginSchema.schema, '');
        expect(offenders).toEqual([]);
    });

    it('accepts a manual-discovery configuration', () => {
        const validate = ajv.compile(pluginSchema.schema);
        const config = {
            name: 'iRobot',
            manualDiscovery: true,
            roombas: [{ name: 'Roomba', blid: 'ABC', password: 'pw' }],
        };

        expect(validate(config), JSON.stringify(validate.errors)).toBe(true);
    });

    it('accepts a cloud-login configuration without roombas', () => {
        const validate = ajv.compile(pluginSchema.schema);

        expect(validate({ name: 'iRobot', email: 'a@example.com', password: 'pw' }), JSON.stringify(validate.errors)).toBe(true);
    });

    it('rejects a roomba without credentials', () => {
        const validate = ajv.compile(pluginSchema.schema);

        expect(validate({ name: 'iRobot', manualDiscovery: true, roombas: [{ name: 'Roomba' }] })).toBe(false);
    });

    it('accepts every value the settings form offers for status and eveStatus', () => {
        const validate = ajv.compile(pluginSchema.schema);

        for (const option of ['status', 'eveStatus']) {
            for (const choice of pluginSchema.schema.properties[option].oneOf) {
                expect(validate({ name: 'iRobot', [option]: choice.enum[0] }), `${option}=${choice.enum[0]}: ${JSON.stringify(validate.errors)}`).toBe(true);
            }
        }
    });

    it('limits the protocol version to what the plugin supports', () => {
        const validate = ajv.compile(pluginSchema.schema);
        const withVersion = (ver: number) => ({ name: 'iRobot', manualDiscovery: true, roombas: [{ name: 'R', blid: 'B', password: 'p', autoConfig: false, info: { ver } }] });

        expect(validate(withVersion(3))).toBe(true);
        expect(validate(withVersion(4))).toBe(false);
        expect(validate(withVersion(1))).toBe(false);
    });
});
