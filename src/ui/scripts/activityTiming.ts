// These helpers are also serialized into the webview; keep them self-contained.
export function formatDurationMs(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }

  const seconds = Math.floor(Math.max(0, value) / 1_000);
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainder = seconds % 60;

  if (hours > 0) {
    return `${hours} h, ${minutes} min, ${remainder} sec`;
  }
  if (minutes > 0) {
    return `${minutes} min, ${remainder} sec`;
  }
  return `${remainder} sec`;
}

export interface ActivityTimerHost {
  now(): number;
  setInterval(callback: () => void, intervalMs: number): number;
  clearInterval(id: number): void;
}

export function createActivityTimer(
  onTick: (elapsedMs: number) => void,
  host: ActivityTimerHost,
): { stop(): number } {
  const startedAt = host.now();
  let stoppedDurationMs: number | undefined;
  const elapsed = () => Math.max(0, host.now() - startedAt);
  // Compute elapsed time from the clock, not the number of delivered ticks.
  // Hidden/throttled panels catch up on the next tick without losing time.
  onTick(0);
  const intervalId = host.setInterval(() => {
    if (stoppedDurationMs === undefined) {
      onTick(elapsed());
    }
  }, 1_000);

  return {
    stop() {
      if (stoppedDurationMs === undefined) {
        stoppedDurationMs = elapsed();
        host.clearInterval(intervalId);
        onTick(stoppedDurationMs);
      }
      return stoppedDurationMs;
    },
  };
}
