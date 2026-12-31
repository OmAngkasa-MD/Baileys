import { EventEmitter } from 'events';
export class FakeWS extends EventEmitter {
    constructor() { super(); this.readyState = 0; FakeWS.instances.push(this); this.sent = []; }
    send(data, cb) { this.sent.push(data); cb?.(); }
    close() { if (this.neverCloses) return; this.readyState = 2; queueMicrotask(() => this._finish()); }
    terminate() { this.terminated = true; this._finish(); }
    _finish() { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', 1000); }
    setMaxListeners(n) { return super.setMaxListeners(n); }
}
FakeWS.instances = [];
FakeWS.CONNECTING = 0; FakeWS.OPEN = 1; FakeWS.CLOSING = 2; FakeWS.CLOSED = 3;
export default FakeWS;
