import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDisconnect, computeBackoffMs, makeReconnectManager } from '../lib/Utils/reconnect-manager.js';

const boom = (statusCode) => ({ output: { statusCode } });
/** manual timer harness: nothing runs until we say so */
const clock = () => {
    const q = [];
    return { setTimeoutFn: (fn, ms) => { const t = { fn, ms, cancelled: false }; q.push(t); return t; }, clearTimeoutFn: (t) => { t.cancelled = true; }, pending: () => q.filter(t => !t.cancelled), q,
        async fire() { const t = q.filter(x => !x.cancelled).shift(); if (!t) return false; t.cancelled = true; t.fn(); await new Promise(r => setImmediate(r)); return true; } };
};

test('classification: user-action conditions are never auto-reconnected', () => {
    for (const code of [401, 403, 440, 411, 500, 463]) {
        const d = classifyDisconnect(boom(code));
        assert.equal(d.shouldReconnect, false, `code ${code}`);
        assert.equal(d.needsUserAction, true);
    }
    assert.equal(classifyDisconnect(boom(401)).category, 'logged-out');
    assert.equal(classifyDisconnect(boom(440)).category, 'connection-replaced');
    assert.equal(classifyDisconnect(boom(403)).category, 'account-restriction');
});

test('classification: transient conditions reconnect; 515 is immediate', () => {
    assert.equal(classifyDisconnect(boom(428)).shouldReconnect, true);
    assert.equal(classifyDisconnect(boom(408)).shouldReconnect, true);
    assert.equal(classifyDisconnect(boom(503)).shouldReconnect, true);
    const r = classifyDisconnect(boom(515));
    assert.equal(r.immediate, true); assert.equal(r.shouldReconnect, true);
    assert.equal(classifyDisconnect(undefined).category, 'unknown');
});

test('backoff grows exponentially, is capped, and jitter stays within bounds', () => {
    const o = { baseDelayMs: 1000, maxDelayMs: 8000, jitter: 0, random: () => 0.5 };
    assert.deepEqual([1, 2, 3, 4, 5, 9].map(a => computeBackoffMs(a, o)), [1000, 2000, 4000, 8000, 8000, 8000]);
    for (let i = 0; i < 200; i++) {
        const v = computeBackoffMs(3, { baseDelayMs: 1000, maxDelayMs: 60000, jitter: 0.3 });
        assert.ok(v >= 2800 && v <= 5200, String(v));
    }
});

test('RECONNECT LOCK: duplicate close events schedule exactly one reconnect', async () => {
    const c = clock(); let connects = 0;
    const m = makeReconnectManager({ connect: async () => { connects++; }, ...c, random: () => 0.5 });
    const a = m.handleDisconnect(boom(428)); const b = m.handleDisconnect(boom(428)); const d = m.handleDisconnect(boom(408));
    assert.equal(a.scheduled, true); assert.equal(b.duplicate, true); assert.equal(d.duplicate, true);
    assert.equal(c.pending().length, 1);
    await c.fire();
    assert.equal(connects, 1);
});

test('does not schedule anything for logged-out / replaced / restricted, and reports needsUserAction', () => {
    const c = clock(); const seen = [];
    const m = makeReconnectManager({ connect: async () => { throw new Error('must not connect'); }, ...c, onNeedsUserAction: (d) => seen.push(d.category) });
    for (const code of [401, 440, 403]) assert.equal(m.handleDisconnect(boom(code)).scheduled, false);
    assert.equal(c.pending().length, 0);
    assert.deepEqual(seen, ['logged-out', 'connection-replaced', 'account-restriction']);
});

test('retry budget: gives up after maxRetries instead of looping forever', async () => {
    const c = clock(); let gaveUp = null;
    const m = makeReconnectManager({ connect: async () => { throw Object.assign(new Error('net'), { output: { statusCode: 408 } }); }, ...c, maxRetries: 3, random: () => 0.5, onGiveUp: (i) => { gaveUp = i; } });
    m.handleDisconnect(boom(408));
    for (let i = 0; i < 10; i++) if (!(await c.fire())) break;
    assert.ok(gaveUp, 'onGiveUp called');
    assert.equal(gaveUp.attempts, 3);
    assert.equal(c.pending().length, 0);
});

test('notifyOpen resets the budget; delays restart from the base', async () => {
    const c = clock();
    const m = makeReconnectManager({ connect: async () => { }, ...c, jitter: 0, baseDelayMs: 1000, random: () => 0.5 });
    assert.equal(m.handleDisconnect(boom(408)).delayMs, 1000); await c.fire();
    assert.equal(m.handleDisconnect(boom(408)).delayMs, 2000); await c.fire();
    m.notifyOpen();
    assert.equal(m.attempts, 0);
    assert.equal(m.handleDisconnect(boom(408)).delayMs, 1000);
});

test('515 restart-required reconnects immediately and does not consume the retry budget', async () => {
    const c = clock();
    const m = makeReconnectManager({ connect: async () => { }, ...c, maxRetries: 1 });
    const r = m.handleDisconnect(boom(515));
    assert.equal(r.delayMs, 0); assert.equal(m.attempts, 0);
    await c.fire();
    assert.equal(m.handleDisconnect(boom(515)).scheduled, true);
});

test('stop() cancels the pending timer and a late connect result cannot resurrect it (graceful shutdown)', async () => {
    const c = clock(); let connects = 0;
    const m = makeReconnectManager({ connect: async () => { connects++; }, ...c });
    m.handleDisconnect(boom(428));
    m.stop();
    assert.equal(c.pending().length, 0);
    assert.equal(m.handleDisconnect(boom(428)).scheduled, false);
    assert.equal(connects, 0);
    m.reset();
    assert.equal(m.handleDisconnect(boom(428)).scheduled, true);
});

test('connect() requires a function', () => {
    assert.throws(() => makeReconnectManager({}), TypeError);
});
