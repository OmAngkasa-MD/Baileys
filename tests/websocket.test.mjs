import test from 'node:test';
import assert from 'node:assert/strict';
import FakeWS from './stubs/ws.mjs';
import { WebSocketClient } from '../lib/Socket/Client/websocket.js';

const mk = () => { const c = new WebSocketClient(new URL('wss://x.test/ws'), { connectTimeoutMs: 50 }); c.connect(); return c; };

test('connect() is idempotent: a second call never creates a second socket', () => {
    FakeWS.instances.length = 0;
    const c = mk(); c.connect(); c.connect();
    assert.equal(FakeWS.instances.length, 1);
});

test('events are forwarded exactly once per underlying event (no duplicate listeners)', () => {
    const c = mk(); const s = FakeWS.instances.at(-1);
    let n = 0; c.on('message', () => n++);
    s.emit('message', Buffer.from('x'));
    assert.equal(n, 1);
});

test('send() on a missing socket calls back with an error instead of hanging', async () => {
    const c = new WebSocketClient(new URL('wss://x.test'), {});
    const err = await new Promise(res => c.send('x', res));
    assert.match(err.message, /not connected/);
    assert.equal(c.send('x'), false);
});

test('close() resolves and nulls the socket on a normal close', async () => {
    const c = mk(); const s = FakeWS.instances.at(-1); s.readyState = 1;
    await c.close();
    assert.equal(c.socket, null);
    assert.equal(s.listenerCount('message'), 0, 'listeners on the detached socket are removed');
});

test('REGRESSION: close() on an already-CLOSED socket returns immediately (used to hang forever)', async () => {
    const c = mk(); const s = FakeWS.instances.at(-1); s.readyState = 3;
    await Promise.race([c.close(), new Promise((_, rej) => setTimeout(() => rej(new Error('close() hung')), 500))]);
    assert.equal(c.socket, null);
});

test('REGRESSION: a peer that never finishes the close handshake is terminated, not awaited forever', async () => {
    const c = new WebSocketClient(new URL('wss://x.test'), { connectTimeoutMs: 10 });
    c.connect(); const s = FakeWS.instances.at(-1); s.readyState = 1; s.neverCloses = true;
    const t0 = Date.now();
    await Promise.race([c.close(), new Promise((_, rej) => setTimeout(() => rej(new Error('close() hung')), 8000))]);
    assert.equal(s.terminated, true);
    assert.ok(Date.now() - t0 < 7000);
    assert.equal(c.socket, null);
});

test('a late error on a detached socket does not throw', async () => {
    const c = mk(); const s = FakeWS.instances.at(-1); s.readyState = 1;
    await c.close();
    assert.doesNotThrow(() => s.emit('error', new Error('late')));
});
