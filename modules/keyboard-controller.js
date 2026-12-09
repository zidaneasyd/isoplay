export function createKeyboardController({
  target,
  svg,
  heldKeys,
  setSpacePressed,
  scheduleRender,
  applyPreset,
  queueResizeGrid,
  adjustActiveElevation,
  performUndo,
  performRedo,
  exportTerrainJSON,
  openImportDialog,
  resetCamera,
  getViewportCenter,
  zoomAtPoint,
  flushQueuedGridResize
}) {
  target.addEventListener("keydown", event => {
    if (event.code === "Space" && !event.repeat && !event.ctrlKey && !event.metaKey) {
      setSpacePressed(true);
      svg.classList.add("pan-ready");
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      heldKeys.add(event.code);
      if (["KeyW", "KeyA", "KeyS", "KeyD"].includes(event.code)) scheduleRender();
      return;
    }

    if (!event.ctrlKey && !event.metaKey) return;

    if (event.key >= "1" && event.key <= "5") {
      event.preventDefault();
      if (!event.repeat) applyPreset(Number(event.key));
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      queueResizeGrid(direction * (event.shiftKey ? 50 : 2), event.repeat);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      adjustActiveElevation(event.key === "ArrowUp" ? 1 : -1);
    } else if (event.code === "KeyZ") {
      event.preventDefault();
      event.shiftKey ? performRedo() : performUndo();
    } else if (event.code === "KeyY") {
      event.preventDefault();
      performRedo();
    } else if (event.code === "KeyE") {
      event.preventDefault();
      if (!event.repeat) exportTerrainJSON();
    } else if (event.code === "KeyO") {
      event.preventDefault();
      if (!event.repeat) openImportDialog();
    } else if (event.key === "0" || event.code === "Digit0") {
      event.preventDefault();
      if (!event.repeat) resetCamera();
    } else if (event.key === "=" || event.key === "+") {
      event.preventDefault();
      const center = getViewportCenter();
      zoomAtPoint(1.25, center.x, center.y);
    } else if (event.key === "-") {
      event.preventDefault();
      const center = getViewportCenter();
      zoomAtPoint(0.8, center.x, center.y);
    }
  });

  target.addEventListener("keyup", event => {
    heldKeys.delete(event.code);
    if (event.code === "Space") {
      setSpacePressed(false);
      svg.classList.remove("pan-ready");
    }
  });

  target.addEventListener("blur", () => {
    heldKeys.clear();
    setSpacePressed(false);
    svg.classList.remove("pan-ready", "file-dragover");
    flushQueuedGridResize();
  });
}
