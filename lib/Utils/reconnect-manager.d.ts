export type DisconnectCategory = 'restart-required' | 'logged-out' | 'connection-replaced' | 'account-restriction' | 'multidevice-mismatch' | 'bad-session' | 'server-unavailable' | 'network-or-timeout' | 'connection-closed' | 'unknown';
export interface DisconnectDecision {
    category: DisconnectCategory;
    shouldReconnect: boolean;
    immediate?: boolean;
    needsUserAction?: boolean;
    reason: string;
}
export declare function classifyDisconnect(error: unknown): DisconnectDecision;
export declare function computeBackoffMs(attempt: number, opts?: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitter?: number;
    random?: () => number;
}): number;
export interface ReconnectManagerOptions {
    connect: () => unknown | Promise<unknown>;
    logger?: any;
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitter?: number;
    maxRetries?: number;
    random?: () => number;
    setTimeoutFn?: typeof setTimeout;
    clearTimeoutFn?: typeof clearTimeout;
    now?: () => number;
    onGiveUp?: (info: { attempts: number; decision: DisconnectDecision; error: unknown }) => void;
    onNeedsUserAction?: (decision: DisconnectDecision, error: unknown) => void;
}
export interface ReconnectResult extends DisconnectDecision {
    scheduled: boolean;
    delayMs?: number;
    attempt?: number;
    duplicate?: boolean;
    gaveUp?: boolean;
}
export declare function makeReconnectManager(opts: ReconnectManagerOptions): {
    handleDisconnect(error: unknown): ReconnectResult;
    notifyOpen(): void;
    stop(): void;
    reset(): void;
    readonly state: 'idle' | 'waiting' | 'connecting' | 'stopped';
    readonly attempts: number;
};
