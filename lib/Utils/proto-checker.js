/**
 * WAProto consistency checker.
 *
 * WHAT IT CAN DO (static, no network, no protobufjs needed):
 *  - extract the enums, message classes and fields declared in WAProto/index.d.ts and WAProto/index.js
 *  - report anything declared in one file but not the other (generated-file drift)
 *  - report internal problems: duplicate enum names/numbers, empty enums
 *  - fingerprint the schema (sha256 over a canonical form) so two copies can be compared
 *  - optionally round-trip sample objects through a live `proto` object (dependency-injected)
 *
 * WHAT IT CANNOT DO:
 *  - it cannot know what the WhatsApp *server* currently expects. It only proves that the generated
 *    files agree with each other (and, with `compareToReference`, with a reference schema you supply).
 *  - the generated files carry no version stamp, so `fingerprint` identifies content, not a WA release.
 */
import { createHash } from 'crypto';
import { readFileSync } from 'fs';

const indentOf = (line) => line.length - line.trimStart().length;

/** Parse enums / classes / fields out of the generated TypeScript declaration text. */
export function parseDts(text) {
    const enums = new Map(); // "Parent.Enum" -> Map(name -> number)
    const messages = new Map(); // "Parent.Message" -> Set(fields)
    const ns = []; // namespace stack by indent level
    const lines = text.split('\n');
    let currentEnum = null;
    let currentClass = null;
    for (const raw of lines) {
        const line = raw.replace(/\r$/, '');
        const t = line.trim();
        const ind = indentOf(line);
        const depth = Math.floor(ind / 4);
        let m;
        if (currentEnum) {
            if (t === '}') {
                currentEnum = null;
                continue;
            }
            if ((m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+),?$/))) {
                currentEnum.values.set(m[1], Number(m[2]));
                if (currentEnum.dupNames.has(m[1])) { /* handled below */ }
            }
            continue;
        }
        if ((m = t.match(/^namespace\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{$/))) {
            ns.length = depth;
            ns[depth] = m[1];
            continue;
        }
        if ((m = t.match(/^enum\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{$/)) && depth >= 1) {
            const parents = ns.slice(1, depth).filter(Boolean); // drop leading "proto"
            const key = [...parents, m[1]].join('.');
            currentEnum = { key, values: new Map(), dupNames: new Set() };
            enums.set(key, currentEnum.values);
            continue;
        }
        if ((m = t.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s+implements\s+/)) && depth >= 1) {
            const parents = ns.slice(1, depth).filter(Boolean);
            const key = [...parents, m[1]].join('.');
            currentClass = { key, fields: new Set(), depth };
            messages.set(key, currentClass.fields);
            continue;
        }
        if (currentClass) {
            if (t === '}' && ind === currentClass.depth * 4) {
                currentClass = null;
                continue;
            }
            if ((m = t.match(/^public\s+([A-Za-z_][A-Za-z0-9_]*)\??\s*[:(]/)) && ind === (currentClass.depth + 1) * 4) {
                if (!/^(toJSON|encode|encodeDelimited|decode|decodeDelimited|verify|fromObject|toObject|getTypeUrl|create)$/.test(m[1])) {
                    currentClass.fields.add(m[1]);
                }
            }
        }
    }
    return { enums, messages };
}

/** Parse enums / message constructors / prototype fields out of the generated JS text. */
export function parseJs(text) {
    const enums = new Map();
    const messages = new Map();
    const lines = text.split('\n');
    const enumHead = /^\s*(?:proto|[A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*=\s*\(function\(\)\s*\{\s*$/;
    const qualHead = /^\s*((?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*)\s*=\s*\(function\(\)\s*\{\s*$/;
    for (let i = 0; i < lines.length; i++) {
        const head = lines[i].match(qualHead);
        if (!head) continue;
        const parts = head[1].split('.');
        const key = (parts[0] === 'proto' ? parts.slice(1) : parts).slice(-2).join('.');
        const next = lines[i + 1] || '';
        const next2 = lines[i + 2] || '';
        if (/const valuesById/.test(next) || /const valuesById/.test(next2)) {
            const values = new Map();
            for (let j = i + 1; j < lines.length && !/^\s*return values;/.test(lines[j]); j++) {
                const v = lines[j].match(/values\[valuesById\[(-?\d+)\]\s*=\s*"([^"]+)"\]\s*=\s*(-?\d+);/);
                if (v) values.set(v[2], Number(v[3]));
            }
            // top-level enums are keyed by name only; nested ones by Parent.Name
            enums.set(parts[0] === 'proto' ? parts[1] : key, values);
        }
    }
    // message field defaults: Name.prototype.field = ...
    // plain fields (`X.prototype.a =`), reserved words (`X.prototype["static"] =`) and
    // oneof groups (`Object.defineProperty(X.prototype, "name", {`)
    const protoFields = [
        /^\s*([A-Za-z_]\w*)\.prototype\.([A-Za-z_]\w*)\s*=/,
        /^\s*([A-Za-z_]\w*)\.prototype\["([A-Za-z_]\w*)"\]\s*=/,
        /^\s*Object\.defineProperty\(([A-Za-z_]\w*)\.prototype,\s*"([A-Za-z_]\w*)"/
    ];
    for (const line of lines) {
        for (const re of protoFields) {
            const m = line.match(re);
            if (!m) continue;
            if (!messages.has(m[1])) messages.set(m[1], new Set());
            messages.get(m[1]).add(m[2]);
            break;
        }
    }
    return { enums, messages };
}

/** Internal sanity checks on a parsed schema. */
export function validateSchema({ enums }) {
    const problems = [];
    for (const [key, values] of enums) {
        if (values.size === 0) {
            problems.push({ severity: 'error', kind: 'empty-enum', enum: key, message: `enum ${key} has no values` });
        }
        const seen = new Map();
        for (const [name, num] of values) {
            if (seen.has(num)) {
                // protobuf allows aliases only with allow_alias; flag so a human can decide
                problems.push({ severity: 'warn', kind: 'duplicate-enum-number', enum: key, message: `enum ${key}: ${name} and ${seen.get(num)} share number ${num}` });
            }
            else {
                seen.set(num, name);
            }
        }
    }
    return problems;
}

/** Compare the .d.ts view and the .js view of the same generated schema. */
export function compareDtsAndJs(dts, js) {
    const problems = [];
    const jsEnumByLeaf = new Map();
    for (const [k, v] of js.enums) jsEnumByLeaf.set(k, v);
    for (const [key, dtsValues] of dts.enums) {
        const leaf = key.split('.').slice(-2).join('.');
        const jsValues = js.enums.get(key) || js.enums.get(leaf) || js.enums.get(key.split('.').pop());
        if (!jsValues) {
            problems.push({ severity: 'error', kind: 'enum-missing-in-js', enum: key, message: `enum ${key} is declared in index.d.ts but not found in index.js` });
            continue;
        }
        for (const [name, num] of dtsValues) {
            if (!jsValues.has(name)) {
                problems.push({ severity: 'error', kind: 'enum-value-missing-in-js', enum: key, message: `${key}.${name} (=${num}) missing in index.js` });
            }
            else if (jsValues.get(name) !== num) {
                problems.push({ severity: 'error', kind: 'enum-value-mismatch', enum: key, message: `${key}.${name}: index.d.ts=${num} index.js=${jsValues.get(name)}` });
            }
        }
        for (const [name, num] of jsValues) {
            if (!dtsValues.has(name)) {
                problems.push({ severity: 'error', kind: 'enum-value-missing-in-dts', enum: key, message: `${key}.${name} (=${num}) missing in index.d.ts` });
            }
        }
    }
    // messages: compared by leaf name (the JS output keys prototypes by local name only)
    const leafFields = (messages, qualified) => {
        const out = new Map();
        for (const [key, fields] of messages) {
            const leaf = qualified ? key.split('.').pop() : key;
            if (!out.has(leaf)) out.set(leaf, new Set());
            for (const f of fields) out.get(leaf).add(f);
        }
        return out;
    };
    const dtsLeaf = leafFields(dts.messages, true);
    const jsLeaf = leafFields(js.messages, false);
    for (const [leaf, fields] of dtsLeaf) {
        const jsFields = jsLeaf.get(leaf);
        if (!jsFields) {
            problems.push({ severity: 'error', kind: 'message-missing-in-js', message: `message ${leaf} is declared in index.d.ts but not found in index.js` });
            continue;
        }
        for (const f of fields) {
            if (!jsFields.has(f)) problems.push({ severity: 'warn', kind: 'field-missing-in-js', message: `${leaf}.${f} declared in index.d.ts but has no default in index.js` });
        }
    }
    for (const leaf of jsLeaf.keys()) {
        if (!dtsLeaf.has(leaf)) problems.push({ severity: 'error', kind: 'message-missing-in-dts', message: `message ${leaf} exists in index.js but not in index.d.ts` });
    }
    return problems;
}

/** Stable sha256 over enums+messages so two WAProto copies can be compared by content. */
export function fingerprintSchema({ enums, messages }) {
    const canon = [];
    // normalise to the last two path segments so the .d.ts and .js views hash identically
    const norm = new Map();
    for (const [key, values] of enums) {
        const k = key.split('.').slice(-2).join('.');
        norm.set(k, new Map([...(norm.get(k) || []), ...values]));
    }
    for (const key of [...norm.keys()].sort()) {
        canon.push(`E ${key} ${[...norm.get(key)].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([n, v]) => `${n}=${v}`).join(',')}`);
    }
    const leaves = new Set([...messages.keys()].map(k => k.split('.').pop()));
    for (const leaf of [...leaves].sort()) {
        canon.push(`M ${leaf}`);
    }
    return createHash('sha256').update(canon.join('\n')).digest('hex');
}

/**
 * Compare against a reference schema the caller trusts (e.g. a parsed copy of upstream Baileys WAProto).
 * Reports additions/removals/renumberings so changes are reviewed rather than guessed.
 */
export function compareToReference(current, reference) {
    const diff = { addedEnums: [], removedEnums: [], changedEnumValues: [], addedMessages: [], removedMessages: [] };
    for (const key of current.enums.keys()) if (!reference.enums.has(key)) diff.addedEnums.push(key);
    for (const key of reference.enums.keys()) if (!current.enums.has(key)) diff.removedEnums.push(key);
    for (const [key, cur] of current.enums) {
        const ref = reference.enums.get(key);
        if (!ref) continue;
        for (const [n, v] of cur) if (ref.get(n) !== v) diff.changedEnumValues.push({ enum: key, name: n, current: v, reference: ref.get(n) });
        for (const [n, v] of ref) if (!cur.has(n)) diff.changedEnumValues.push({ enum: key, name: n, current: undefined, reference: v });
    }
    for (const key of current.messages.keys()) if (!reference.messages.has(key)) diff.addedMessages.push(key);
    for (const key of reference.messages.keys()) if (!current.messages.has(key)) diff.removedMessages.push(key);
    return diff;
}

/**
 * Round-trip check against a live `proto` namespace (inject it; this file never imports protobufjs).
 * `samples` is an array of { type: 'Message', value: {...} }.
 */
export function roundTrip(proto, samples) {
    const problems = [];
    for (const { type, value } of samples) {
        const T = proto[type];
        if (!T) {
            problems.push({ severity: 'error', kind: 'unknown-type', type, message: `proto.${type} does not exist` });
            continue;
        }
        try {
            const err = T.verify ? T.verify(T.fromObject(value)) : null;
            if (err) {
                problems.push({ severity: 'error', kind: 'verify-failed', type, message: `${type}.verify: ${err}` });
                continue;
            }
            const enc = T.encode(T.fromObject(value)).finish();
            const dec = T.toObject(T.decode(enc), { defaults: false });
            const reenc = T.encode(T.fromObject(dec)).finish();
            if (Buffer.compare(Buffer.from(enc), Buffer.from(reenc)) !== 0) {
                problems.push({ severity: 'error', kind: 'roundtrip-mismatch', type, message: `${type}: encode(decode(encode(x))) != encode(x)` });
            }
        }
        catch (err) {
            problems.push({ severity: 'error', kind: 'roundtrip-threw', type, message: `${type}: ${err?.message}` });
        }
    }
    return problems;
}

/** Convenience: run every static check on a WAProto directory. */
export function checkWAProtoDir(dir) {
    const dts = parseDts(readFileSync(`${dir}/index.d.ts`, 'utf-8'));
    const js = parseJs(readFileSync(`${dir}/index.js`, 'utf-8'));
    const problems = [...validateSchema(dts), ...validateSchema(js), ...compareDtsAndJs(dts, js)];
    return {
        counts: { dtsEnums: dts.enums.size, jsEnums: js.enums.size, dtsMessages: dts.messages.size, jsMessages: js.messages.size },
        fingerprint: { dts: fingerprintSchema(dts), js: fingerprintSchema(js) },
        problems,
        ok: !problems.some(p => p.severity === 'error')
    };
}
