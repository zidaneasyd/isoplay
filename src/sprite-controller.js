import { HW, HH, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES } from "./config.js";
import { HistoryManager } from "./history.js";

function cloneSnapshot(snapshot) {
  return snapshot ? { ...snapshot } : null;
}

/**
 * Manages imported sprite state, isometric drag snapping, selection, and undo/redo history.
 */
export function createSpriteController({ onHistoryChange = () => {} } = {}) {
  const history = new HistoryManager({ maxEntries: MAX_UNDO_ENTRIES, maxBytes: MAX_UNDO_BYTES });
  let spriteMode = false;
  let current = null;
  let selected = false;
  let dragStart = null;

  function pushHistory(prev, next) {
    history.push({ prev, next, byteSize: 64 });
    onHistoryChange();
  }

  function setMode(enabled) {
    spriteMode = Boolean(enabled);
    if (!spriteMode) {
      selected = false;
      dragStart = null;
    }
  }

  function importSprite({ bitmap, name = "sprite", width, height, x, y }) {
    const prev = cloneSnapshot(current);
    const resolvedW = width ?? bitmap.width;
    const resolvedH = height ?? bitmap.height;
    const nextX = x ?? Math.round(-resolvedW / 2);
    const nextY = y ?? Math.round(-resolvedH / 2);

    current = {
      bitmap,
      width: resolvedW,
      height: resolvedH,
      name,
      x: nextX,
      y: nextY
    };
    selected = spriteMode;
    dragStart = null;
    pushHistory(prev, cloneSnapshot(current));
    return getSprite();
  }

  function setSelected(nextSelected) {
    const value = Boolean(nextSelected && spriteMode && current);
    if (value === selected) return false;
    selected = value;
    if (!selected) dragStart = null;
    return true;
  }

  function isPointInside(wx, wy) {
    return Boolean(
      current &&
      wx >= current.x &&
      wx <= current.x + current.width &&
      wy >= current.y &&
      wy <= current.y + current.height
    );
  }

  function beginDrag(wx, wy) {
    if (!spriteMode || !current) return false;
    selected = true;
    dragStart = { wx, wy, spriteX: current.x, spriteY: current.y };
    return true;
  }

  function updateDrag(wx, wy, { freeMove = false } = {}) {
    if (!dragStart || !current) return false;
    const dx = wx - dragStart.wx;
    const dy = wy - dragStart.wy;

    let nextX;
    let nextY;
    if (freeMove) {
      nextX = Math.round(dragStart.spriteX + dx);
      nextY = Math.round(dragStart.spriteY + dy);
    } else {
      const dr = Math.round(dx / (2 * HW) + dy / (2 * HH));
      const dc = Math.round(dy / (2 * HH) - dx / (2 * HW));
      nextX = dragStart.spriteX + (dr - dc) * HW;
      nextY = dragStart.spriteY + (dr + dc) * HH;
    }

    if (nextX === current.x && nextY === current.y) return false;
    current.x = nextX;
    current.y = nextY;
    return true;
  }

  function endDrag() {
    if (!dragStart) return false;
    const prevX = dragStart.spriteX;
    const prevY = dragStart.spriteY;
    dragStart = null;
    if (current && (current.x !== prevX || current.y !== prevY)) {
      pushHistory({ ...current, x: prevX, y: prevY }, cloneSnapshot(current));
      return true;
    }
    return false;
  }

  function nudge(dx, dy) {
    if (!spriteMode || !current || !selected || (dx === 0 && dy === 0)) return false;
    const prev = cloneSnapshot(current);
    current.x += dx;
    current.y += dy;
    pushHistory(prev, cloneSnapshot(current));
    return true;
  }

  function deleteSprite() {
    if (!current) return false;
    const prev = cloneSnapshot(current);
    current = null;
    selected = false;
    dragStart = null;
    pushHistory(prev, null);
    return true;
  }

  function applyHistoryEntry(entry, isRedo) {
    current = cloneSnapshot(isRedo ? entry.next : entry.prev);
    selected = Boolean(current && spriteMode);
    dragStart = null;
    onHistoryChange();
  }

  function undo() {
    const entry = history.takeUndo();
    if (!entry) return false;
    applyHistoryEntry(entry, false);
    return true;
  }

  function redo() {
    const entry = history.takeRedo();
    if (!entry) return false;
    applyHistoryEntry(entry, true);
    return true;
  }

  function getSprite() {
    return current ? { ...current, selected } : null;
  }

  return {
    get undoCount() { return history.undoCount; },
    get redoCount() { return history.redoCount; },
    isModeEnabled: () => spriteMode,
    isSelected: () => selected,
    isDragging: () => dragStart !== null,
    getSprite,
    setMode,
    importSprite,
    setSelected,
    isPointInside,
    beginDrag,
    updateDrag,
    endDrag,
    nudge,
    deleteSprite,
    undo,
    redo
  };
}
