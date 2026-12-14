import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { parseBinSensors, resolveConfig } from '../src/config';
import { parseOffAction } from '../src/offAction';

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

// Hand-written configs leave options out, so a missing option must behave like the default in the schema.
describe('resolveConfig', () => {
    const resolved = resolveConfig({ name: 'iRobot', platform: 'iRobot' }) as unknown as Record<string, unknown>;

    // Settings that `resolveConfig` turns into another shape: the schema default is the text the user would write.
    const readAs: Record<string, (schemaDefault: unknown) => unknown> = {
        offAction: parseOffAction,
        bin: parseBinSensors,
    };

    it.each(
        Object.entries(pluginSchema.schema.properties as Record<string, { default?: unknown }>)
            .filter(([, property]) => property.default !== undefined),
    )('uses the schema default for %s', (key, property) => {
        const expected = readAs[key] ? readAs[key](property.default) : property.default;

        expect(resolved[key]).toEqual(expected);
    });

    it('keeps what the user wrote', () => {
        const config = resolveConfig({ name: 'iRobot', platform: 'iRobot', accessoryType: 'switch', lowBattery: 35, bin: 'motion', offAction: 'stop:none', hideStuckSensor: true });

        expect(config).toMatchObject({ accessoryType: 'switch', lowBattery: 35, bin: ['motion'], hideStuckSensor: true });
        expect(config.offAction).toEqual({ first: 'stop', second: undefined });
    });

    it('does not change the config it is given', () => {
        const raw = { name: 'iRobot', platform: 'iRobot' };

        resolveConfig(raw);
        expect(raw).toEqual({ name: 'iRobot', platform: 'iRobot' });
    });

    it('falls back to the default for a value of the wrong kind', () => {
        expect(resolveConfig({ name: 'iRobot', platform: 'iRobot', accessoryType: 'lamp', lowBattery: 'low' as unknown as number }))
            .toMatchObject({ accessoryType: 'fan', lowBattery: 20 });
    });

    it('never lets a value of the wrong kind through, because it would fail later inside an event handler', () => {
        const wrong = { name: 'iRobot', platform: 'iRobot', fanSpeed: 'yes', hideStuckSensor: 'no', status: 42, eveStatus: ['x'],
            offAction: 7, roombas: 'none', lowBattery: Number.NaN };

        expect(resolveConfig(wrong as never)).toMatchObject({
            fanSpeed: true, hideStuckSensor: false, status: 'auto', eveStatus: 'auto', roombas: [], lowBattery: 20, offAction: { first: 'pause', second: 'dock' },
        });
    });

    it('shows every option exactly once in the settings form layout', () => {
        const inLayout: string[] = [];
        const walk = (items: unknown[]) => items.forEach((item) => {
            if (typeof item === 'string') {
                inLayout.push(item);
            } else if ((item as { key?: string }).key) {
                // A list (such as the robots) has its own layout for one entry, checked in the next test.
                inLayout.push((item as { key: string }).key);
            } else {
                walk((item as { items?: unknown[] }).items ?? []);
            }
        });

        walk(pluginSchema.layout);

        expect(inLayout.sort()).toEqual(Object.keys(pluginSchema.schema.properties).sort());
    });

    // Without an explicit layout for one list entry, the Homebridge settings form shows the "Robots" list empty:
    // no entries and no "Add robot" button, so robots cannot be added or seen. The entry layout must be one template
    // that holds every field of a robot, at any depth.
    it('has one layout template for an entry of the robots list, with every robot field in it', () => {
        const list = pluginSchema.layout[0].items.find((item: { key?: string }) => item?.key === 'roombas');

        expect(list).toMatchObject({ key: 'roombas', type: 'array' });
        expect(list.items).toHaveLength(1);

        const inEntry: string[] = [];
        const walk = (items: unknown[]) => items.forEach((item) => {
            if (typeof item === 'string') {
                inEntry.push(item.replace('roombas[].', ''));
            } else {
                walk((item as { items?: unknown[] }).items ?? []);
            }
        });
        const fields = (properties: Record<string, { properties?: Record<string, unknown> }>, prefix = ''): string[] =>
            Object.entries(properties).flatMap(([key, value]) => value.properties ? fields(value.properties as never, `${prefix}${key}.`) : [`${prefix}${key}`]);

        walk(list.items);

        expect(inEntry.sort()).toEqual(fields(pluginSchema.schema.properties.roombas.items.properties).sort());
    });

    it('gives every option a title and a description without typos or Title Case sentences', () => {
        const texts: string[] = [];
        const walk = (node: unknown) => {
            if (node && typeof node === 'object') {
                for (const [key, value] of Object.entries(node)) {
                    if ((key === 'title' || key === 'description') && typeof value === 'string') {
                        texts.push(value);
                    }
                    walk(value);
                }
            }
        };

        walk(pluginSchema.schema);

        expect(texts.filter(text => /defualt|Homekit|Roomba's\b(?! (?:bin|software|serial|mac|protocol|sku))/.test(text))).toEqual([]);
        expect(Object.values(pluginSchema.schema.properties).every(option => (option as { description?: string }).description)).toBe(true);
    });
});
