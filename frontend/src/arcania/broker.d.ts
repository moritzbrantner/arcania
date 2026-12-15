export class PeerSession extends EventTarget {
  constructor(options: { apiBase: string; iceServers: RTCIceServer[] });
  host(): Promise<void>;
  join(code: string): Promise<void>;
  displayCode: string;
  signaling: WebSocket | null;
  sendReliable(data: unknown): void;
  close(): void;
}
