import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageRetryManager, RetryReason } from '../lib/Utils/message-retry-manager.js';

const log = { debug() {}, info() {}, warn() {}, error() {} };

test('retries are bounded by maxMsgRetryCount', () => {
    const m = new MessageRetryManager(log, 3);
    for (let i = 0; i < 3; i++) { assert.equal(m.hasExceededMaxRetries('X'), false); m.incrementRetryCount('X'); }
    assert.equal(m.hasExceededMaxRetries('X'), true);
});

test('REGRESSION: undefined maxMsgRetryCount no longer means unlimited retries', () => {
    for (const bad of [undefined, 0, -1, NaN, '3']) {
        const m = new MessageRetryManager(log, bad);
        for (let i = 0; i < 5; i++) m.incrementRetryCount('Y');
        assert.equal(m.hasExceededMaxRetries('Y'), true, `limit for ${String(bad)}`);
    }
});

test('retry counters are per message id and cleared on success/failure', () => {
    const m = new MessageRetryManager(log, 5);
    m.incrementRetryCount('A'); m.incrementRetryCount('A'); m.incrementRetryCount('B');
    assert.equal(m.getRetryCount('A'), 2); assert.equal(m.getRetryCount('B'), 1);
    m.markRetrySuccess('A'); assert.equal(m.getRetryCount('A'), 0);
    m.markRetryFailed('B'); assert.equal(m.getRetryCount('B'), 0);
});

test('recent message cache returns the stored message and is removed on success', () => {
    const m = new MessageRetryManager(log, 5);
    m.addRecentMessage('jid1', 'M1', { text: 'hi' });
    assert.deepEqual(m.getRecentMessage('jid1', 'M1').message, { text: 'hi' });
    m.markRetrySuccess('M1');
    assert.equal(m.getRecentMessage('jid1', 'M1'), undefined);
});

test('REGRESSION: evicting an old entry does not orphan the index of the same id re-added elsewhere', async () => {
    const m = new MessageRetryManager(log, 5);
    m.addRecentMessage('jidA', 'SAME', { v: 1 });
    m.addRecentMessage('jidB', 'SAME', { v: 2 });   // index now points at jidB
    m.recentMessagesMap.delete(m.keyToString({ to: 'jidA', id: 'SAME' })); // dispose of the OLD key
    m.markRetrySuccess('SAME');                     // must still find and remove the jidB entry
    assert.equal(m.getRecentMessage('jidB', 'SAME'), undefined);
});

test('REGRESSION: a rejecting phone-request callback does not become an unhandled rejection', async () => {
    const m = new MessageRetryManager(log, 5);
    let unhandled = null;
    const h = (e) => { unhandled = e; };
    process.once('unhandledRejection', h);
    m.schedulePhoneRequest('Z', async () => { throw new Error('boom'); }, 5);
    await new Promise(r => setTimeout(r, 40));
    process.off('unhandledRejection', h);
    assert.equal(unhandled, null);
});

test('MAC errors force immediate session recreation; unknown codes map to UnknownError', () => {
    const m = new MessageRetryManager(log, 5);
    assert.equal(m.shouldRecreateSession('j', true, RetryReason.SignalErrorBadMac).recreate, true);
    assert.equal(m.parseRetryErrorCode('99'), RetryReason.UnknownError);
    assert.equal(m.parseRetryErrorCode(''), undefined);
});

test('clear() cancels pending timers', () => {
    const m = new MessageRetryManager(log, 5);
    m.schedulePhoneRequest('T', () => { throw new Error('must not run'); }, 20);
    m.clear();
    return new Promise(r => setTimeout(r, 50));
});
