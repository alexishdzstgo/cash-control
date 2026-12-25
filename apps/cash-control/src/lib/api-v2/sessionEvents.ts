export type SessionAuthEvent = {
  kind: "owner_expired" | "operator_expired";
  code?: string;
  message?: string;
};

type SessionAuthListener = (event: SessionAuthEvent) => void;

const listeners = new Set<SessionAuthListener>();

export function emitSessionAuthEvent(event: SessionAuthEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Un listener no debe interrumpir al resto
    }
  }
}

export function subscribeSessionAuthEvent(
  listener: SessionAuthListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
