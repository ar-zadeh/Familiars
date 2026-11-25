/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * yielder.ts (new in the port): cooperative scheduling for the world build. The original built its world in one
 * go behind a full-page loading screen; inside the manor's webview the UI must stay responsive, so every heavy
 * loop checks `due()` and awaits `yield()`, which hands the main thread back to the browser until the next
 * frame has painted, and throws `BuildCancelled` once the build is no longer wanted (quality change or unmount).
 * No DOM access at module load (tests import modules that import this one).
 */

export class BuildCancelled extends Error {
  constructor() {
    super('Abyssal Garden build cancelled');
  }
}

/**
 * One display frame: rAF, then a task right after that frame's paint (a timer while the document is hidden or
 * outside a page, where rAF does not run). Chains of MessageChannel / scheduler.yield() tasks only let Chrome
 * paint every ~100 ms (its render-starvation limit), so the build is paced on frames instead.
 */
function frame(): Promise<void> {
  if (typeof requestAnimationFrame === 'undefined' || (typeof document !== 'undefined' && document.hidden)) {
    return new Promise((r) => setTimeout(r, 16));
  }
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}

export class Yielder {
  private sliceStart = 0;

  /**
   * @param cancelled polled at every yield; true aborts the build with BuildCancelled
   * @param budgetMs  work per slice (one slice per display frame) before handing the thread back
   */
  constructor(private readonly cancelled: () => boolean, private readonly budgetMs = 14) {
    this.sliceStart = now();
  }

  /** True when the current slice has used its budget. Cheap enough to call every few hundred iterations. */
  due(): boolean {
    return now() - this.sliceStart > this.budgetMs;
  }

  /** Hand the thread back to the browser until the next frame has painted. */
  async yield(): Promise<void> {
    await frame();
    if (this.cancelled()) {
      throw new BuildCancelled();
    }
    this.sliceStart = now();
  }

  /** Same as yield(), named for waits on the GPU (fences only update between tasks). */
  frame(): Promise<void> {
    return this.yield();
  }

  /** Yield only if the slice is used up. */
  async check(): Promise<void> {
    if (this.due()) {
      await this.yield();
    }
  }
}

/** A yielder that never yields (tests, synchronous callers). */
export const NO_YIELD = {
  due: () => false,
  yield: async () => undefined,
  check: async () => undefined,
  frame: async () => undefined,
} as unknown as Yielder;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
