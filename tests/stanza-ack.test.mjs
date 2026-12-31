import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAckStanza } from '../lib/Utils/stanza-ack.js';

const msg = (extra = {}) => ({ tag: 'message', attrs: { id: 'ID1', from: '123@s.whatsapp.net', type: 'text', ...extra } });

test('ACK success: correct class, id, destination, no error attr', () => {
    const a = buildAckStanza(msg(), undefined, '999@s.whatsapp.net');
    assert.equal(a.tag, 'ack');
    assert.deepEqual(a.attrs, { id: 'ID1', to: '123@s.whatsapp.net', class: 'message', type: 'text', from: '999@s.whatsapp.net' });
});

test('NACK / error ACK carries the code as a string', () => {
    const a = buildAckStanza(msg(), 487, '999@s.whatsapp.net');
    assert.equal(a.attrs.error, '487');
    assert.equal(a.attrs.id, 'ID1');
});

test('ACK of one message never takes data from another (message id tracking)', () => {
    const a = buildAckStanza(msg({ id: 'A' }), undefined, 'me');
    const b = buildAckStanza(msg({ id: 'B', from: '555@s.whatsapp.net' }), 500, 'me');
    assert.equal(a.attrs.id, 'A'); assert.equal(b.attrs.id, 'B');
    assert.equal(a.attrs.error, undefined); assert.equal(b.attrs.to, '555@s.whatsapp.net');
});

test('group participant / recipient are preserved; receipt ACK has no `from`', () => {
    const a = buildAckStanza({ tag: 'receipt', attrs: { id: 'R', from: 'g@g.us', participant: 'p@s.whatsapp.net', recipient: 'r@s.whatsapp.net' } }, undefined, 'me');
    assert.equal(a.attrs.participant, 'p@s.whatsapp.net');
    assert.equal(a.attrs.recipient, 'r@s.whatsapp.net');
    assert.equal(a.attrs.class, 'receipt');
    assert.equal(a.attrs.from, undefined);
});

test('buildAckStanza is pure: does not mutate the input node', () => {
    const n = msg(); const copy = JSON.parse(JSON.stringify(n));
    buildAckStanza(n, 463, 'me');
    assert.deepEqual(n, copy);
});
