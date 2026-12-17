export interface CrossTabPurgeMessage {
  readonly type: 'PURGE_LOCAL_CACHE';
  readonly reason: string;
  readonly timestamp: number;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
}

export interface CrossTabPurgeChannel {
  broadcastPurge(reason: string): void;
  subscribe(handler: (message: CrossTabPurgeMessage) => void): () => void;
  close(): void;
}

function isCrossTabPurgeMessage(value: unknown): value is CrossTabPurgeMessage {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.type === 'PURGE_LOCAL_CACHE' &&
    typeof candidate.reason === 'string' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  );
}

export function createCrossTabPurgeChannel(
  channelName: string,
  channelFactory?: (name: string) => BroadcastChannelLike,
): CrossTabPurgeChannel {
  let channel: BroadcastChannelLike | null = null;
  let closed = false;

  if (channelFactory) {
    channel = channelFactory(channelName);
  } else if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(channelName);
  }

  const listeners = new Set<(event: MessageEvent) => void>();

  return {
    broadcastPurge(reason: string): void {
      if (closed || !channel) {
        return;
      }
      const message: CrossTabPurgeMessage = {
        type: 'PURGE_LOCAL_CACHE',
        reason,
        timestamp: Date.now(),
      };
      channel.postMessage(message);
    },

    subscribe(handler: (message: CrossTabPurgeMessage) => void): () => void {
      if (closed || !channel) {
        return () => {};
      }
      const listener = (event: MessageEvent): void => {
        if (isCrossTabPurgeMessage(event.data)) {
          handler(event.data);
        }
      };
      listeners.add(listener);
      channel.addEventListener('message', listener);
      return () => {
        if (listeners.delete(listener) && channel) {
          channel.removeEventListener('message', listener);
        }
      };
    },

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      if (channel) {
        for (const listener of listeners) {
          channel.removeEventListener('message', listener);
        }
        listeners.clear();
        channel.close();
        channel = null;
      }
    },
  };
}
