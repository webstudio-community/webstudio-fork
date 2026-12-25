const maxTrackedKeys = 10_000;

/** In memory: the self-hosted builder runs as a single process. */
export const createRateLimit = ({
  limit,
  windowMs,
}: {
  limit: number;
  windowMs: number;
}) => {
  const attempts = new Map<string, { count: number; resetAt: number }>();

  const consume = (key: string, now = Date.now()) => {
    const current = attempts.get(key);
    if (current !== undefined && current.resetAt > now) {
      current.count += 1;
      return current.count <= limit;
    }
    if (attempts.size >= maxTrackedKeys) {
      for (const [trackedKey, { resetAt }] of attempts) {
        if (resetAt <= now) {
          attempts.delete(trackedKey);
        }
      }
      if (attempts.size >= maxTrackedKeys) {
        return false;
      }
    }
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  };

  const reset = (key: string) => {
    attempts.delete(key);
  };

  return { consume, reset };
};
