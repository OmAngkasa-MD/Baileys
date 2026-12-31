/**
 * Opt-in reconnect helper. Baileys itself never reconnects (the caller owns that decision); this module
 * gives callers a safe implementation so they do not hand-roll one that loops, double-connects, or keeps
 * hammering an account the server has restricted.
 *
 * It is pure policy + timers: no sockets, no WhatsApp protocol. `connect` is YOUR function that creates a
 * new socket. By the time Baileys emits `connection: 'close'` the old socket has already been torn down
 * (`end()` closes the websocket, clears timers and removes listeners), so the manager never has to.
 */
const CODES = {
    connectionClosed: 428,
    connectionLost: 408, // same number as timedOut
    connectionReplaced: 440,
    loggedOut: 401,
    badSession: 500,
    restartRequired: 515,
    multideviceMismatch: 411,
    forbidden: 403,
    unavailableService: 503,
    accountRestricted: 463
};
/**
 * @returns {{ category: string, shouldReconnect: boolean, immediate?: boolean, needsUserAction?: boolean, reason: string }}
 */
export function classifyDisconnect(error) {
    const code = error?.output?.statusCode ?? error?.statusCode;
    switch (code) {
        case CODES.restartRequired:
            // expected right after pairing / server-requested restart: reconnect at once, not a failure
            return { category: 'restart-required', shouldReconnect: true, immediate: true, reason: 'server asked for a restart (normal after pairing)' };
        case CODES.loggedOut:
            return { category: 'logged-out', shouldReconnect: false, needsUserAction: true, reason: 'device was logged out; credentials are no longer valid, re-pair required' };
        case CODES.connectionReplaced:
            // reconnecting would just kick the other session out again and fight forever
            return { category: 'connection-replaced', shouldReconnect: false, needsUserAction: true, reason: 'another session replaced this one; reconnecting would start a tug-of-war' };
        case CODES.forbidden:
        case CODES.accountRestricted:
            return { category: 'account-restriction', shouldReconnect: false, needsUserAction: true, reason: 'server rejected the account (restriction/forbidden); retrying will not help and can worsen it' };
        case CODES.multideviceMismatch:
            return { category: 'multidevice-mismatch', shouldReconnect: false, needsUserAction: true, reason: 'multi-device mismatch; the account must be re-linked' };
        case CODES.badSession:
            return { category: 'bad-session', shouldReconnect: false, needsUserAction: true, reason: 'session/credentials rejected as invalid; inspect or reset auth state deliberately (it is NOT deleted automatically)' };
        case CODES.unavailableService:
            return { category: 'server-unavailable', shouldReconnect: true, reason: 'server temporarily unavailable' };
        case CODES.connectionLost:
            return { category: 'network-or-timeout', shouldReconnect: true, reason: 'connection lost or timed out' };
        case CODES.connectionClosed:
            return { category: 'connection-closed', shouldReconnect: true, reason: 'connection closed' };
        default:
            // unknown: be conservative-but-useful, retry with backoff and a bounded budget
            return { category: 'unknown', shouldReconnect: true, reason: `unclassified disconnect (code ${code ?? 'none'})` };
    }
}
/** Exponential backoff with full-range jitter, capped. Exposed for tests/tuning. */
export function computeBackoffMs(attempt, { baseDelayMs = 1000, maxDelayMs = 60000, jitter = 0.3, random = Math.random } = {}) {
    const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
    const spread = exp * jitter;
    return Math.max(0, Math.round(exp - spread + random() * spread * 2));
}
export function makeReconnectManager({ connect, logger, baseDelayMs = 1000, maxDelayMs = 60000, jitter = 0.3, maxRetries = 10, random = Math.random, setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout, now = Date.now, onGiveUp, onNeedsUserAction }) {
    if (typeof connect !== 'function') {
        throw new TypeError('makeReconnectManager: `connect` must be a function that creates a new socket');
    }
    let state = 'idle'; // idle | waiting | connecting | stopped
    let attempts = 0;
    let timer = null;
    let runId = 0; // invalidates stale in-flight connect() results after stop()
    const log = (level, obj, msg) => logger?.[level]?.(obj, msg);
    const run = async (id) => {
        timer = null;
        if (state === 'stopped' || id !== runId) {
            return;
        }
        state = 'connecting';
        try {
            await connect();
            // success of connect() only means a socket was created; `notifyOpen` resets the budget
            if (state === 'connecting' && id === runId) {
                state = 'idle';
            }
        }
        catch (err) {
            log('error', { err: err?.message, attempts }, 'reconnect: connect() threw');
            if (state !== 'stopped' && id === runId) {
                state = 'idle';
                schedule(classifyDisconnect(err), err);
            }
        }
    };
    const schedule = (decision, error) => {
        if (state === 'stopped') {
            return { scheduled: false, ...decision };
        }
        if (state === 'waiting' || state === 'connecting') {
            // RECONNECT LOCK: a reconnect is already pending/in flight; a second close event must not start another
            log('debug', { state }, 'reconnect: already pending, ignoring duplicate disconnect');
            return { scheduled: false, duplicate: true, ...decision };
        }
        if (!decision.shouldReconnect) {
            log('warn', { category: decision.category, reason: decision.reason, statusCode: error?.output?.statusCode }, 'reconnect: not reconnecting automatically');
            if (decision.needsUserAction) {
                onNeedsUserAction?.(decision, error);
            }
            return { scheduled: false, ...decision };
        }
        if (!decision.immediate) {
            attempts += 1;
            if (attempts > maxRetries) {
                log('error', { attempts, maxRetries, category: decision.category }, 'reconnect: retry budget exhausted');
                onGiveUp?.({ attempts: attempts - 1, decision, error });
                return { scheduled: false, gaveUp: true, ...decision };
            }
        }
        const delayMs = decision.immediate ? 0 : computeBackoffMs(attempts, { baseDelayMs, maxDelayMs, jitter, random });
        state = 'waiting';
        const id = ++runId;
        log('info', { attempt: attempts, delayMs, category: decision.category, at: now() }, 'reconnect: scheduled');
        timer = setTimeoutFn(() => { void run(id); }, delayMs);
        timer?.unref?.();
        return { scheduled: true, delayMs, attempt: attempts, ...decision };
    };
    return {
        /** call from your `connection.update` handler when connection === 'close' */
        handleDisconnect(error) {
            return schedule(classifyDisconnect(error), error);
        },
        /** call when connection === 'open': resets the retry budget */
        notifyOpen() {
            attempts = 0;
            if (state === 'connecting') {
                state = 'idle';
            }
        },
        /** cancel any pending reconnect (graceful shutdown) */
        stop() {
            state = 'stopped';
            runId += 1;
            if (timer) {
                clearTimeoutFn(timer);
                timer = null;
            }
        },
        /** allow reconnecting again after stop() / after the user fixed the problem (e.g. re-paired) */
        reset() {
            if (timer) {
                clearTimeoutFn(timer);
                timer = null;
            }
            runId += 1;
            attempts = 0;
            state = 'idle';
        },
        get state() { return state; },
        get attempts() { return attempts; }
    };
}
