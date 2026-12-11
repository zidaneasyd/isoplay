export function bindKeyboardInput({ targetWindow = window, canvas, inputState, actions }) {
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
      inputState.isSpacePressed = true;
      canvas.classList.add("pan-ready");
      return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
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
      if (!e.repeat) actions.applyPreset(Number(e.key));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      actions.resizeGrid(e.shiftKey ? 50 : 2, e.repeat);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      actions.resizeGrid(e.shiftKey ? -50 : -2, e.repeat);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      actions.adjustElevation(1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      actions.adjustElevation(-1);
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
    }
  });

  targetWindow.addEventListener("blur", () => {
    heldKeys.clear();
    inputState.isSpacePressed = false;
    canvas.classList.remove("pan-ready");
    canvas.classList.remove("file-dragover");
    actions.flushPendingResize();
  });
}
