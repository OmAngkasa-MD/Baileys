import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { useMultiFileAuthState } from '../lib/Utils/use-multi-file-auth-state.js';

const tmp = () => mkdtemp(join(tmpdir(), 'ab-auth-'));

test('credentials persist and are restored (session restoration)', async () => {
    const dir = await tmp();
    try {
        const a = await useMultiFileAuthState(dir);
        a.state.creds.me = { id: '1@s.whatsapp.net' };
        await a.saveCreds();
        const b = await useMultiFileAuthState(dir);
        assert.deepEqual(b.state.creds.me, { id: '1@s.whatsapp.net' });
    } finally { await rm(dir, { recursive: true, force: true }); }
});

test('no temp files are left behind after concurrent saves, and the file stays valid JSON', async () => {
    const dir = await tmp();
    try {
        const a = await useMultiFileAuthState(dir);
        a.state.creds.n = 0;
        await Promise.all(Array.from({ length: 25 }, (_, i) => { a.state.creds.n = i; return a.saveCreds(); }));
        assert.deepEqual((await readdir(dir)).filter(f => f.endsWith('.tmp')), []);
        JSON.parse(await readFile(join(dir, 'creds.json'), 'utf8'));
    } finally { await rm(dir, { recursive: true, force: true }); }
});

test('REGRESSION: a corrupt creds.json is reported, not silently replaced by a fresh registration', async () => {
    const dir = await tmp();
    try {
        await writeFile(join(dir, 'creds.json'), '{"me":{"id":"1@s.wha');
        await assert.rejects(() => useMultiFileAuthState(dir), /corrupt|unreadable/);
    } finally { await rm(dir, { recursive: true, force: true }); }
});

test('missing creds.json (first run) still creates fresh credentials', async () => {
    const dir = await tmp();
    try { assert.equal((await useMultiFileAuthState(dir)).state.creds.fresh, true); }
    finally { await rm(dir, { recursive: true, force: true }); }
});

test('keys: set / get / delete round trip', async () => {
    const dir = await tmp();
    try {
        const { state } = await useMultiFileAuthState(dir);
        await state.keys.set({ session: { 'a:1': { k: 1 } } });
        assert.deepEqual((await state.keys.get('session', ['a:1']))['a:1'], { k: 1 });
        await state.keys.set({ session: { 'a:1': null } });
        assert.equal((await state.keys.get('session', ['a:1']))['a:1'], null);
    } finally { await rm(dir, { recursive: true, force: true }); }
});
