import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDts, parseJs, validateSchema, compareDtsAndJs, fingerprintSchema, compareToReference, roundTrip, checkWAProtoDir } from '../lib/Utils/proto-checker.js';

const DTS = `export namespace proto {
    enum Color {
        RED = 0,
        BLUE = 1
    }
    class Thing implements IThing {
        public name?: (string|null);
        public static encode(m: IThing): Writer;
    }
    namespace Thing {
        enum Kind {
            A = 0,
            B = 5
        }
    }
}`;
const JS = `
    proto.Color = (function() {
        const valuesById = {}, values = Object.create(valuesById);
        values[valuesById[0] = "RED"] = 0;
        values[valuesById[1] = "BLUE"] = 1;
        return values;
    })();
    proto.Thing = (function() {
        function Thing(p) {}
        Thing.prototype.name = null;
        Thing.Kind = (function() {
            const valuesById = {}, values = Object.create(valuesById);
            values[valuesById[0] = "A"] = 0;
            values[valuesById[1] = "B"] = 5;
            return values;
        })();
        return Thing;
    })();`;

test('parseDts extracts enums, nested enums and fields', () => {
    const d = parseDts(DTS);
    assert.deepEqual([...d.enums.keys()].sort(), ['Color', 'Thing.Kind']);
    assert.equal(d.enums.get('Thing.Kind').get('B'), 5);
    assert.ok(d.messages.get('Thing').has('name'));
    assert.ok(!d.messages.get('Thing').has('encode'), 'static helpers are not fields');
});

test('parseJs extracts enums in the generated pattern', () => {
    const j = parseJs(JS);
    assert.equal(j.enums.get('Color').get('BLUE'), 1);
    assert.equal(j.enums.get('Thing.Kind').get('B'), 5);
    assert.ok(j.messages.get('Thing').has('name'));
});

test('consistent d.ts/js pair has no problems and equal fingerprints', () => {
    const d = parseDts(DTS), j = parseJs(JS);
    assert.deepEqual(compareDtsAndJs(d, j), []);
    assert.equal(fingerprintSchema(d), fingerprintSchema(j));
});

test('detects an enum number mismatch (schema drift)', () => {
    const d = parseDts(DTS), j = parseJs(JS.replace('"B"] = 5', '"B"] = 6'));
    const p = compareDtsAndJs(d, j);
    assert.ok(p.some(x => x.kind === 'enum-value-mismatch' && /Thing\.Kind\.B/.test(x.message)));
});

test('detects enum value / enum / message missing on either side', () => {
    const d = parseDts(DTS);
    const noBlue = parseJs(JS.replace('values[valuesById[1] = "BLUE"] = 1;', ''));
    assert.ok(compareDtsAndJs(d, noBlue).some(x => x.kind === 'enum-value-missing-in-js'));
    const extra = parseJs(JS + '\n  Ghost.prototype.x = null;');
    assert.ok(compareDtsAndJs(d, extra).some(x => x.kind === 'message-missing-in-dts'));
    const noThing = parseJs(JS.replace(/Thing\.prototype\.name = null;/, '').replace('Thing.Kind', 'Zzz.Kind'));
    assert.ok(compareDtsAndJs(d, noThing).some(x => x.severity === 'error'));
});

test('validateSchema flags empty enums and duplicate numbers', () => {
    const p = validateSchema({ enums: new Map([['E', new Map()], ['F', new Map([['a', 1], ['b', 1]])]]) });
    assert.ok(p.some(x => x.kind === 'empty-enum'));
    assert.ok(p.some(x => x.kind === 'duplicate-enum-number'));
});

test('compareToReference reports additions, removals and renumbering without guessing', () => {
    const cur = parseDts(DTS);
    const ref = parseDts(DTS.replace('B = 5', 'B = 2').replace('class Thing', 'class Other').replace('implements IThing {', 'implements IThing {'));
    const diff = compareToReference(cur, ref);
    assert.ok(diff.changedEnumValues.some(c => c.name === 'B' && c.current === 5 && c.reference === 2));
});

test('roundTrip reports unknown types, verify failures and passes a sane codec', () => {
    const codec = {
        verify: () => null,
        fromObject: (o) => o,
        encode: (o) => ({ finish: () => Buffer.from(JSON.stringify(o)) }),
        decode: (b) => JSON.parse(Buffer.from(b).toString()),
        toObject: (m) => m
    };
    assert.deepEqual(roundTrip({ Message: codec }, [{ type: 'Message', value: { a: 1 } }]), []);
    assert.equal(roundTrip({}, [{ type: 'Nope', value: {} }])[0].kind, 'unknown-type');
    const bad = { ...codec, verify: () => 'bad field' };
    assert.equal(roundTrip({ Message: bad }, [{ type: 'Message', value: {} }])[0].kind, 'verify-failed');
    const lossy = { ...codec, decode: () => ({ a: 2 }), };
    assert.equal(roundTrip({ Message: lossy }, [{ type: 'Message', value: { a: 1 } }])[0].kind, 'roundtrip-mismatch');
});

test('the shipped WAProto/index.js and index.d.ts agree with each other', () => {
    const r = checkWAProtoDir(new URL('../WAProto', import.meta.url).pathname);
    assert.deepEqual(r.problems.filter(p => p.severity === 'error'), []);
    assert.equal(r.fingerprint.dts, r.fingerprint.js);
    assert.ok(r.counts.dtsEnums > 100 && r.counts.dtsEnums === r.counts.jsEnums);
});
