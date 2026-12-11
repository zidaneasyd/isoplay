import { HW, HH, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES } from "./config.js";
import { HistoryManager } from "./history.js";

const ENTRY_BYTES = 64;

function cloneSnapshot(snapshot) {
  return snapshot ? { ...snapshot } : null;
}

function bitmapBytes(width, height) {
  return Math.max(ENTRY_BYTES, Math.round(width) * Math.round(height) * 4);
}

/**
 * Manages imported sprite state, isometric drag snapping, selection, and undo/redo history.
 * Koordinat sprite relatif terhadap titik origin grid (sudut atas tile 0,0), sehingga sprite
 * tetap menempel pada tile yang sama ketika luas grid berubah.
 */
export function createSpriteController({ onHistoryChange = () => {} } = {}) {
  const history = new HistoryManager({ maxEntries: MAX_UNDO_ENTRIES, maxBytes: MAX_UNDO_BYTES });
  let spriteMode = false;
  let current = null;
  let selected = false;
  let dragStart = null;
  let lastNudgeEntry = null;

  function pushHistory(prev, next, byteSize = ENTRY_BYTES) {
    const entry = { prev, next, byteSize };
    history.push(entry);
    lastNudgeEntry = null;
    onHistoryChange();
    return entry;
  }

  function setMode(enabled) {
    spriteMode = Boolean(enabled);
    if (!spriteMode) {
      // Drag yang sedang berjalan tetap dicatat agar perpindahannya bisa di-undo.
      endDrag();
      selected = false;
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
    pushHistory(prev, cloneSnapshot(current), bitmapBytes(resolvedW, resolvedH));
    return getSprite();
  }

  function setSelected(nextSelected) {
    const value = Boolean(nextSelected && spriteMode && current);
    if (!value) cancelDrag();
    if (value === selected) return false;
    selected = value;
    return true;
  }

  /** Batalkan drag aktif dan kembalikan sprite ke posisi sebelum drag (tanpa entri riwayat). */
  function cancelDrag() {
    if (!dragStart) return false;
    if (current) {
      current.x = dragStart.spriteX;
      current.y = dragStart.spriteY;
    }
    dragStart = null;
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

  /**
   * Geser sprite per piksel. Dengan coalesce=true (key repeat), geseran digabung ke entri
   * nudge terakhir sehingga satu kali tahan tombol = satu langkah undo.
   */
  function nudge(dx, dy, { coalesce = false } = {}) {
    if (!spriteMode || !current || !selected || dragStart || (dx === 0 && dy === 0)) return false;
    const prev = cloneSnapshot(current);
    current.x += dx;
    current.y += dy;
    if (coalesce && lastNudgeEntry && history.redoCount === 0 && history.peekUndo() === lastNudgeEntry) {
      lastNudgeEntry.next = cloneSnapshot(current);
      onHistoryChange();
    } else {
      lastNudgeEntry = pushHistory(prev, cloneSnapshot(current));
    }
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
    lastNudgeEntry = null;
    onHistoryChange();
  }

  function undo() {
    cancelDrag();
    const entry = history.takeUndo();
    if (!entry) return false;
    applyHistoryEntry(entry, false);
    return true;
  }

  function redo() {
    cancelDrag();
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
    cancelDrag,
    nudge,
    deleteSprite,
    undo,
    redo
  };
}
