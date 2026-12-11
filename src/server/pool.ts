export type Release = () => void;

export interface SlotPool {
  acquire(timeoutMs: number): Promise<Release | null>;
}

export function createSlotPool(size: number): SlotPool {
  const waiting: (() => void)[] = [];
  let active = 0;

  const handOn = (): void => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  const releaseOnce = (): Release => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      handOn();
    };
  };

  return {
    acquire: (timeoutMs) => {
      if (active < size) {
        active += 1;
        return Promise.resolve(releaseOnce());
      }
      return new Promise((resolve) => {
        const grant = (): void => {
          clearTimeout(timer);
          resolve(releaseOnce());
        };
        const timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(grant), 1);
          resolve(null);
        }, timeoutMs);
        waiting.push(grant);
      });
    },
  };
}
