export interface HeartbeatDeps {
  // Whether what the worker's jobs need (MongoDB, Redis) answers now.
  answers: () => Promise<boolean>;
  // Records the time of the beat, in seconds since the epoch.
  stamp: (seconds: number) => Promise<unknown>;
  everyMs: number;
}

// The worker's sign of life: a stamp each time what it needs answers. The
// container's healthcheck reads its age, so a stuck event loop, a lost
// MongoDB or a lost Redis turns the worker unhealthy. The next beat waits
// for the previous one, and a beat that fails only leaves the stamp to age.
// Answers the function that stops it.
export function startHeartbeat({ answers, stamp, everyMs }: HeartbeatDeps) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function beat() {
    try {
      if (await answers()) await stamp(Math.floor(Date.now() / 1000));
    } catch (error) {
      console.warn(`worker heartbeat failed: ${error}`);
    }
    if (!stopped) timer = setTimeout(beat, everyMs);
  }
  void beat();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
