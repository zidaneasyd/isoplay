export function createRenderLoop({ update, renderFrame, hasPendingWork, getLastRebuildMs, fpsStatEl }) {
  let rafHandle = null;
  let lastFrameTime = performance.now();
  let fpsAccumTime = 0;
  let fpsFrameCount = 0;

  function scheduleRender() {
    if (rafHandle !== null || document.hidden) return;
    lastFrameTime = performance.now();
    rafHandle = requestAnimationFrame(gameLoop);
  }

  function gameLoop(now) {
    rafHandle = null;
    const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    update(dt);
    renderFrame();
    fpsAccumTime += dt;
    fpsFrameCount++;

    if (hasPendingWork() && !document.hidden) {
      if (fpsAccumTime >= 0.25) {
        const fps = Math.round(fpsFrameCount / fpsAccumTime);
        fpsStatEl.textContent = `${fps} FPS (${getLastRebuildMs().toFixed(1)} ms)`;
        fpsAccumTime = 0;
        fpsFrameCount = 0;
      }
      rafHandle = requestAnimationFrame(gameLoop);
    } else {
      fpsAccumTime = 0;
      fpsFrameCount = 0;
      fpsStatEl.textContent = `Idle (${getLastRebuildMs().toFixed(1)} ms)`;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && hasPendingWork()) scheduleRender();
  });

  return { scheduleRender };
}
