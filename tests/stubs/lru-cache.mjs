// Minimal LRUCache: max + dispose semantics (dispose fires on delete, overwrite, eviction, clear). TTL ignored.
export class LRUCache {
    constructor(opts = {}) { this.max = opts.max ?? Infinity; this.dispose = opts.dispose; this.m = new Map(); }
    set(k, v) { if (this.m.has(k)) { const o = this.m.get(k); this.m.delete(k); this.dispose?.(o, k, 'set'); } this.m.set(k, v); while (this.m.size > this.max) { const [ek, ev] = this.m.entries().next().value; this.m.delete(ek); this.dispose?.(ev, ek, 'evict'); } return this; }
    get(k) { return this.m.get(k); }
    has(k) { return this.m.has(k); }
    delete(k) { if (!this.m.has(k)) return false; const v = this.m.get(k); this.m.delete(k); this.dispose?.(v, k, 'delete'); return true; }
    clear() { for (const [k, v] of [...this.m]) { this.m.delete(k); this.dispose?.(v, k, 'delete'); } }
}
