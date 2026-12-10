export function createStatusReporter(statusMsgEl, durationMs = 3200) {
  let clearTimer = null;
  return function showStatus(text, isError = false) {
    statusMsgEl.style.color = isError ? "#ff7b72" : "#78beff";
    statusMsgEl.textContent = text;
    if (clearTimer !== null) clearTimeout(clearTimer);
    clearTimer = setTimeout(() => {
      statusMsgEl.textContent = "";
      clearTimer = null;
    }, durationMs);
  };
}

export function bindToolbar({ topbarEl, commands }) {
  topbarEl.addEventListener("mousedown", e => e.preventDefault());
  topbarEl.addEventListener("click", e => {
    const button = e.target.closest("[data-action]");
    if (!button) return;

    const action = button.dataset.action;
    if (action.startsWith("preset")) {
      commands.preset(Number(action.slice(6)));
    } else {
      commands[action]?.();
    }

    const dropdown = button.closest(".dropdown");
    if (dropdown) {
      dropdown.style.display = "none";
      setTimeout(() => (dropdown.style.display = ""), 150);
    }
  });
}
