import type { RemoteProfile, RemoteReply } from "../../../src/remote/remoteLink";

export type VoiceIntent =
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "stop" }
  | { kind: "boost" }
  | { kind: "status" }
  | { kind: "watch" }
  | { kind: "stealth"; on: boolean }
  | { kind: "lantern"; on: boolean }
  | { kind: "startProfile"; profile: RemoteProfile; reason?: string }
  | { kind: "startTemp"; fahrenheit: number; seconds: number; label: string; reason: string }
  | { kind: "advice"; fahrenheit: number; seconds: number; label: string; message: string }
  | { kind: "chat"; reply: string }
  | { kind: "help" };

export interface VoiceContext {
  history?: { u: string; a: string }[];
  rigStatus?: RemoteReply | null;
}

export function clampFahrenheit(f: number): number;
export function clampSeconds(s: number): number;
export function parseVoiceCommand(rawText: string, availableProfiles?: RemoteProfile[]): VoiceIntent;
export function interpretVoiceInput(
  rawText: string,
  availableProfiles?: RemoteProfile[],
  env?: Record<string, string | undefined>,
  context?: VoiceContext,
): Promise<VoiceIntent>;
export function checkPinInText(rawText: string, expectedPin?: string): { matched: boolean; cleaned: string };
