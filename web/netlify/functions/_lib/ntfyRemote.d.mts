export function normalizeCode(code: string): string;
export function commandTopic(code: string): string;
export function replyTopic(code: string): string;
export function signState(secret: string, payload: Record<string, unknown>): string;
export function verifyState(secret: string, token: string): Record<string, unknown> | null;
