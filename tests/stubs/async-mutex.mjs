export class Mutex {
    constructor() { this.p = Promise.resolve(); }
    acquire() { let release; const next = new Promise(r => (release = r)); const prev = this.p; this.p = prev.then(() => next); return prev.then(() => release); }
    runExclusive(fn) { return this.acquire().then(async (rel) => { try { return await fn(); } finally { rel(); } }); }
}
