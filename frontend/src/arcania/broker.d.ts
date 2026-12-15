export class Lobby extends EventTarget {
  constructor(options: {
    apiBase: string;
    topology: "host";
    iceServers: RTCIceServer[];
  });
  host(size: number): Promise<void>;
  join(code: string): Promise<void>;
  displayCode: string;
  hostParticipantId: string;
  maxParticipants: number;
  sendReliable(peerId: string, data: unknown): void;
  close(): void;
}
export function refreshTurnIceServers(session: Lobby): Promise<unknown>;
