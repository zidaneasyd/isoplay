import {
  MIN_GRID, MAX_GRID, MAX_ELEVATION, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES
} from "./config.js";
import { HistoryManager } from "./history.js";
import { createPresetHeightMap, resizeHeightMap, remapTileIndices, rebuildHeightHistogram } from "./terrain-model.js";

export function createTerrainController({ getState, setState, callbacks }) {
  const history = new HistoryManager({ maxEntries: MAX_UNDO_ENTRIES, maxBytes: MAX_UNDO_BYTES });
  function updatePresetLabel(label) {
    setState({ currentPresetLabel: label });
    callbacks.updatePresetLabel(label);
  }

  function recomputeMaxHeight() {
    const { heightMap, heightHistogram } = getState();
    setState({ currentMaxHeight: rebuildHeightHistogram(heightMap, heightHistogram) });
  }

  function syncMaxHeightFromHistogram() {
    const { heightHistogram } = getState();
    let maxHeight = 0;
    for (let h = MAX_ELEVATION; h >= 0; h--) {
      if (heightHistogram[h] > 0) {
        maxHeight = h;
        break;
      }
    }
    setState({ currentMaxHeight: maxHeight });
  }

  function pushHistory(entry) {
    history.push(entry);
    callbacks.updateHistoryHud();
  }

  function markModelChanged() {
    callbacks.markModelChanged();
  }

  function remapSelection(fromGridSize, toGridSize) {
    const { activeTiles, hoveredTile } = getState();
    if (fromGridSize !== toGridSize && activeTiles.size > 0) {
      const remapped = remapTileIndices(activeTiles, fromGridSize, toGridSize);
      activeTiles.clear();
      for (const index of remapped) activeTiles.add(index);
    }
    if (hoveredTile && (hoveredTile.r >= toGridSize || hoveredTile.c >= toGridSize)) {
      setState({ hoveredTile: null });
    }
  }

  function applyHistoryEntry(entry, isRedo) {
    if (entry.type === "tiles") {
      const { heightMap, heightHistogram } = getState();
      const targetValues = isRedo ? entry.nextValues : entry.prevValues;

      for (let i = 0; i < entry.indices.length; i++) {
        const index = entry.indices[i];
        const current = heightMap[index];
        const next = targetValues[i];
        if (current !== next) {
          heightMap[index] = next;
          heightHistogram[current]--;
          heightHistogram[next]++;
        }
      }

      syncMaxHeightFromHistogram();
      updatePresetLabel(isRedo ? entry.nextLabel : entry.prevLabel);
    } else if (entry.type === "snapshot") {
      const state = getState();
      const targetSize = isRedo ? entry.nextGridSize : entry.prevGridSize;
      const sourceMap = isRedo ? entry.nextMap : entry.prevMap;
      const fromGridSize = state.gridSize;

      setState({ gridSize: targetSize, heightMap: sourceMap.slice() });
      remapSelection(fromGridSize, targetSize);
      callbacks.updateGridMetrics();
      recomputeMaxHeight();
      updatePresetLabel(isRedo ? entry.nextLabel : entry.prevLabel);
    }

    markModelChanged();
  }

  function performUndo() {
    const entry = history.takeUndo();
    if (!entry) return;
    applyHistoryEntry(entry, false);
    callbacks.updateHistoryHud();
    callbacks.showStatus(`Undo (${history.undoCount} tersisa)`);
  }

  function performRedo() {
    const entry = history.takeRedo();
    if (!entry) return;
    applyHistoryEntry(entry, true);
    callbacks.updateHistoryHud();
    callbacks.showStatus(`Redo (${history.redoCount} tersisa)`);
  }

  function applyPreset(num) {
    const state = getState();
    const preset = createPresetHeightMap(state.gridSize, num, MAX_ELEVATION);
    if (!preset) return;

    const prevMap = state.heightMap.slice();
    const prevLabel = state.currentPresetLabel;
    let changed = false;
    for (let i = 0; i < preset.heightMap.length; i++) {
      if (preset.heightMap[i] !== prevMap[i]) {
        changed = true;
        break;
      }
    }
    if (!changed && preset.label === prevLabel) return;

    setState({ heightMap: preset.heightMap });
    updatePresetLabel(preset.label);
    recomputeMaxHeight();

    const nextMap = getState().heightMap;
    pushHistory({
      type: "snapshot",
      prevGridSize: state.gridSize,
      nextGridSize: state.gridSize,
      prevMap,
      nextMap: nextMap.slice(),
      prevLabel,
      nextLabel: preset.label,
      byteSize: prevMap.byteLength + nextMap.byteLength
    });
    markModelChanged();
  }

  function resizeGrid(delta) {
    const state = getState();
    const nextSize = Math.max(MIN_GRID, Math.min(MAX_GRID, state.gridSize + delta));
    if (nextSize === state.gridSize) return;

    const prevGridSize = state.gridSize;
    const prevMap = state.heightMap.slice();
    const prevLabel = state.currentPresetLabel;
    const nextMap = resizeHeightMap(state.heightMap, state.gridSize, nextSize);
    const nextActive = remapTileIndices(state.activeTiles, state.gridSize, nextSize);
    state.activeTiles.clear();
    for (const index of nextActive) state.activeTiles.add(index);

    setState({ gridSize: nextSize, heightMap: nextMap });
    const hoveredTile = getState().hoveredTile;
    if (hoveredTile && (hoveredTile.r >= nextSize || hoveredTile.c >= nextSize)) {
      setState({ hoveredTile: null });
    }

    callbacks.updateGridMetrics();
    recomputeMaxHeight();
    const currentMap = getState().heightMap;
    pushHistory({
      type: "snapshot",
      prevGridSize,
      nextGridSize: nextSize,
      prevMap,
      nextMap: currentMap.slice(),
      prevLabel,
      nextLabel: getState().currentPresetLabel,
      byteSize: prevMap.byteLength + currentMap.byteLength
    });
    markModelChanged();
  }

  function adjustActiveElevation(delta) {
    const state = getState();
    if (state.activeTiles.size === 0) return;

    const count = state.activeTiles.size;
    const tmpIndices = new Uint32Array(count);
    const tmpPrev = new Uint8Array(count);
    const tmpNext = new Uint8Array(count);
    let changedCount = 0;
    let maxNewHeight = 0;

    for (const index of state.activeTiles) {
      const prev = state.heightMap[index];
      const next = Math.max(0, Math.min(MAX_ELEVATION, prev + delta));
      if (next !== prev) {
        state.heightMap[index] = next;
        state.heightHistogram[prev]--;
        state.heightHistogram[next]++;
        tmpIndices[changedCount] = index;
        tmpPrev[changedCount] = prev;
        tmpNext[changedCount] = next;
        changedCount++;
        if (next > maxNewHeight) maxNewHeight = next;
      }
    }

    if (changedCount === 0) return;

    const prevLabel = state.currentPresetLabel;
    updatePresetLabel("Kustom");
    if (maxNewHeight > state.currentMaxHeight) {
      setState({ currentMaxHeight: maxNewHeight });
    } else {
      syncMaxHeightFromHistogram();
    }

    const indices = tmpIndices.slice(0, changedCount);
    const prevValues = tmpPrev.slice(0, changedCount);
    const nextValues = tmpNext.slice(0, changedCount);
    pushHistory({
      type: "tiles",
      indices,
      prevValues,
      nextValues,
      prevLabel,
      nextLabel: "Kustom",
      byteSize: indices.byteLength + prevValues.byteLength + nextValues.byteLength
    });
    markModelChanged();
  }

  function applyImportedMap(imported) {
    const state = getState();
    const prevGridSize = state.gridSize;
    const prevMap = state.heightMap.slice();
    const prevLabel = state.currentPresetLabel;

    setState({ gridSize: imported.gridSize, heightMap: imported.heightMap });
    state.activeTiles.clear();
    for (const index of imported.activeTiles) state.activeTiles.add(index);
    setState({ hoveredTile: null });
    updatePresetLabel(imported.preset);
    callbacks.updateGridMetrics();
    recomputeMaxHeight();

    const nextMap = getState().heightMap;
    pushHistory({
      type: "snapshot",
      prevGridSize,
      nextGridSize: imported.gridSize,
      prevMap,
      nextMap: nextMap.slice(),
      prevLabel,
      nextLabel: imported.preset,
      byteSize: prevMap.byteLength + nextMap.byteLength
    });
    markModelChanged();
  }

  return {
    get undoCount() {
      return history.undoCount;
    },
    get redoCount() {
      return history.redoCount;
    },
    applyPreset,
    resizeGrid,
    adjustActiveElevation,
    applyImportedMap,
    performUndo,
    performRedo,
    recomputeMaxHeight
  };
}
