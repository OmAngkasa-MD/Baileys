import WebSocket from 'ws';
import { DEFAULT_ORIGIN } from '../../Defaults/index.js';
import { AbstractSocketClient } from './types.js';
export class WebSocketClient extends AbstractSocketClient {
    constructor() {
        super(...arguments);
        this.socket = null;
    }
    get isOpen() {
        return this.socket?.readyState === WebSocket.OPEN;
    }
    get isClosed() {
        return this.socket === null || this.socket?.readyState === WebSocket.CLOSED;
    }
    get isClosing() {
        return this.socket === null || this.socket?.readyState === WebSocket.CLOSING;
    }
    get isConnecting() {
        return this.socket?.readyState === WebSocket.CONNECTING;
    }
    connect() {
        if (this.socket) {
            return;
        }
        this.socket = new WebSocket(this.url, {
            origin: DEFAULT_ORIGIN,
            headers: this.config.options?.headers,
            handshakeTimeout: this.config.connectTimeoutMs,
            timeout: this.config.connectTimeoutMs,
            agent: this.config.agent
        });
        this.socket.setMaxListeners(0);
        const events = ['close', 'error', 'upgrade', 'message', 'open', 'ping', 'pong', 'unexpected-response'];
        for (const event of events) {
            this.socket?.on(event, (...args) => this.emit(event, ...args));
        }
    }
    async close() {
        const socket = this.socket;
        if (!socket) {
            return;
        }
        // already closed: 'close' will never fire again, so do not wait for it
        if (socket.readyState === WebSocket.CLOSED) {
            this.socket = null;
            return;
        }
        const closeTimeoutMs = Math.max(this.config?.connectTimeoutMs || 0, 5000);
        await new Promise(resolve => {
            let timer;
            const done = () => {
                clearTimeout(timer);
                resolve();
            };
            socket.once('close', done);
            // a peer that never completes the close handshake must not hang shutdown forever
            timer = setTimeout(() => {
                try {
                    socket.terminate();
                }
                catch (err) {
                    this.emit('close-error', err);
                }
                done();
            }, closeTimeoutMs);
            timer.unref?.();
            try {
                socket.close();
            }
            catch (err) {
                this.emit('close-error', err);
                try {
                    socket.terminate();
                }
                catch { /* terminate on an already-dead socket is a no-op; nothing left to clean */ }
                done();
            }
        });
        socket.removeAllListeners();
        // a late 'error' on a detached socket must not become an uncaught exception
        socket.on('error', () => { });
        if (this.socket === socket) {
            this.socket = null;
        }
    }
    send(str, cb) {
        if (!this.socket) {
            // never leave a promisified caller waiting on a callback that will not fire
            cb?.(new Error('WebSocket is not connected'));
            return false;
        }
        this.socket.send(str, cb);
        return true;
    }
}
//# sourceMappingURL=websocket.js.map