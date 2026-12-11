export function bindKeyboardInput({ targetWindow = window, canvas, inputState, actions, isSpriteMode = () => false }) {
  const { heldKeys } = inputState;

  targetWindow.addEventListener("keydown", e => {
    if (e.ctrlKey && e.altKey && !e.metaKey && !e.repeat && e.code === "KeyW") {
      e.preventDefault();
      actions.toggleWireframe();
      return;
    }
    if (e.ctrlKey && e.altKey && !e.metaKey && !e.repeat && e.code === "KeyP") {
      e.preventDefault();
      actions.exportSprite();
      return;
    }
    if (e.ctrlKey && e.altKey && !e.metaKey && !e.repeat && e.code === "KeyM") {
      e.preventDefault();
      actions.toggleMapPreview();
      return;
    }
    if (e.altKey && e.code === "KeyF" && !e.repeat && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      actions.toggleFpsMonitor();
      return;
    }
    if (e.code === "Space" && !e.repeat && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      inputState.isSpacePressed = true;
      canvas.classList.add("pan-ready");
      actions.onSpaceChange?.(true);
      return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.code === "Escape") {
        if (isSpriteMode() && !e.repeat) actions.deselectSprite?.();
        return;
      }
      if (e.code === "Delete" || e.code === "Backspace") {
        if (isSpriteMode() && !e.repeat) {
          e.preventDefault();
          actions.deleteSprite?.();
        }
        return;
      }
      if (
        e.shiftKey &&
        isSpriteMode() &&
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code) &&
        actions.nudgeSprite?.(e.code, e.repeat)
      ) {
        e.preventDefault();
        return;
      }
      heldKeys.add(e.code);
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
        actions.scheduleRender();
      }
      return;
    }

    if (!e.ctrlKey && !e.metaKey) return;

    if (e.key >= "1" && e.key <= "5") {
      e.preventDefault();
      if (!isSpriteMode() && !e.repeat) actions.applyPreset(Number(e.key));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (!isSpriteMode()) actions.resizeGrid(e.shiftKey ? 50 : 2, e.repeat);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (!isSpriteMode()) actions.resizeGrid(e.shiftKey ? -50 : -2, e.repeat);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isSpriteMode()) actions.adjustElevation(1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isSpriteMode()) actions.adjustElevation(-1);
    } else if (e.code === "KeyZ") {
      e.preventDefault();
      if (e.shiftKey) actions.redo();
      else actions.undo();
    } else if (e.code === "KeyY") {
      e.preventDefault();
      actions.redo();
    } else if (e.code === "KeyE") {
      e.preventDefault();
      if (!e.repeat) actions.exportMap();
    } else if (e.code === "KeyO") {
      e.preventDefault();
      if (!e.repeat) actions.importMap();
    } else if (e.key === "0" || e.code === "Digit0") {
      e.preventDefault();
      if (!e.repeat) actions.resetCamera();
    } else if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      actions.zoomAtCenter(1.25);
    } else if (e.key === "-") {
      e.preventDefault();
      actions.zoomAtCenter(0.8);
    }
  });

  targetWindow.addEventListener("keyup", e => {
    heldKeys.delete(e.code);
    if (e.code === "Space") {
      inputState.isSpacePressed = false;
      canvas.classList.remove("pan-ready");
      actions.onSpaceChange?.(false);
    }
  });

  targetWindow.addEventListener("blur", () => {
    heldKeys.clear();
    inputState.isSpacePressed = false;
    canvas.classList.remove("pan-ready");
    canvas.classList.remove("file-dragover");
    actions.onSpaceChange?.(false);
    actions.flushPendingResize();
  });
}
