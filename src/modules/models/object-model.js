const actorCubeDefinition = Object.freeze({
  id: "cube",
  footprint: Object.freeze([Object.freeze([0, 0])]),
  heightLevels: 4,
  colors: Object.freeze({
    top: "#9e9e9e",
    right: "#848484",
    left: "#6c6c6c",
    outline: null,
  }),
});
const defaultCubeDefinition = Object.freeze({
  ...actorCubeDefinition,
  colors: Object.freeze({ top: "#404040", right: "#2d2d2d", left: "#252525", outline: null }),
});

export function createObjectModel() {
  const objects = new Map();
  const occupancy = new Map();
  const verticalBounds = new Map();
  let nextId = 1;

  function cellKey(col, row) {
    return `${col},${row}`;
  }

  // Objek hasil restore/impor membawa id miliknya sendiri; penghitung harus melewatinya
  // agar objek baru tidak memakai id yang sama dan menimpa objek yang sudah ada.
  function reserveId(id) {
    const match = /^object-(\d+)$/.exec(id);
    if (!match) return;
    const value = Number(match[1]);
    if (Number.isSafeInteger(value)) nextId = Math.max(nextId, value + 1);
  }

  function allocateId() {
    let id = `object-${nextId}`;
    while (objects.has(id)) {
      nextId += 1;
      id = `object-${nextId}`;
    }
    nextId += 1;
    return id;
  }

  function hasAt(col, row) {
    return (occupancy.get(cellKey(col, row))?.size ?? 0) > 0;
  }

  function canOccupy(object, col, row, bounds = verticalBounds.get(object.id)) {
    for (const [offsetCol, offsetRow] of actorCubeDefinition.footprint) {
      const ids = occupancy.get(cellKey(col + offsetCol, row + offsetRow));
      if (!ids) continue;
      for (const id of ids) {
        if (id === object.id) continue;
        const other = objects.get(id);
        if (object.collision !== false && other?.collision !== false) {
          const current = bounds ?? { bottom: 0, top: object.thickness ?? 4 };
          const occupied = verticalBounds.get(id) ?? { bottom: 0, top: other?.thickness ?? 4 };
          if (current.bottom < occupied.top && occupied.bottom < current.top) return false;
        }
      }
    }
    return true;
  }

  function occupy(object) {
    for (const [offsetCol, offsetRow] of actorCubeDefinition.footprint) {
      const key = cellKey(object.col + offsetCol, object.row + offsetRow);
      const ids = occupancy.get(key) ?? new Set();
      ids.add(object.id);
      occupancy.set(key, ids);
    }
  }

  function vacate(object) {
    for (const [offsetCol, offsetRow] of actorCubeDefinition.footprint) {
      const key = cellKey(object.col + offsetCol, object.row + offsetRow);
      const ids = occupancy.get(key);
      ids?.delete(object.id);
      if (ids?.size === 0) occupancy.delete(key);
    }
  }

  return {
    addCubeAt(col, row, type = "default", supportPlatformId = null, bounds = null) {
      if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
      const object = {
        id: allocateId(),
        definitionId: actorCubeDefinition.id,
        type: type === "actor" ? "actor" : "default",
        thickness: 4,
        collision: true,
        col,
        row,
        supportPlatformId: supportPlatformId ?? null,
        ...(bounds?.supportObjectId ? { supportObjectId: bounds.supportObjectId } : {}),
      };
      const actualBounds = bounds ?? { bottom: 0, top: object.thickness };
      if (!canOccupy(object, col, row, actualBounds)) return null;
      objects.set(object.id, object);
      verticalBounds.set(object.id, { bottom: actualBounds.bottom, top: actualBounds.top });
      occupy(object);
      return object;
    },
    restore(object, bounds = null) {
      if (!object || typeof object.id !== "string" || !Number.isInteger(object.col) || !Number.isInteger(object.row)
        || object.definitionId !== actorCubeDefinition.id || objects.has(object.id)) return false;
      const thickness = Number.isInteger(object.thickness) ? Math.max(1, Math.min(255, object.thickness)) : 4;
      const stored = {
        ...object,
        type: object.type === "actor" ? "actor" : "default",
        thickness,
        collision: object.collision !== false,
        ...(object.supportObjectId ? { supportObjectId: object.supportObjectId } : {}),
      };
      const actualBounds = bounds ?? { bottom: 0, top: thickness };
      if (!canOccupy(stored, stored.col, stored.row, actualBounds)) return false;
      reserveId(stored.id);
      objects.set(stored.id, stored);
      verticalBounds.set(stored.id, { bottom: actualBounds.bottom, top: actualBounds.top });
      occupy(stored);
      return true;
    },
    remove(id) {
      const object = objects.get(id);
      if (!object) return null;
      objects.delete(id);
      verticalBounds.delete(id);
      vacate(object);
      return object;
    },
    move(id, col, row, supportPlatformId = null, bounds = null) {
      const object = objects.get(id);
      if (!object || !Number.isInteger(col) || !Number.isInteger(row)
        || (object.col === col && object.row === row)) return false;
      const actualBounds = bounds ?? { bottom: 0, top: object.thickness ?? 4 };
      if (!canOccupy(object, col, row, actualBounds)) return false;
      vacate(object);
      object.col = col;
      object.row = row;
      object.supportPlatformId = supportPlatformId;
      if (bounds?.supportObjectId) object.supportObjectId = bounds.supportObjectId;
      else delete object.supportObjectId;
      verticalBounds.set(id, { bottom: actualBounds.bottom, top: actualBounds.top });
      occupy(object);
      return true;
    },
    setType(id, type) {
      if (type !== "default" && type !== "actor") return false;
      const object = objects.get(id);
      if (!object || object.type === type) return false;
      object.type = type;
      return true;
    },
    setThickness(id, thickness) {
      const object = objects.get(id);
      if (!object || !Number.isInteger(thickness) || thickness < 1 || thickness > 255 || object.thickness === thickness) return false;
      const previousThickness = object.thickness;
      const previousBounds = new Map(verticalBounds);
      object.thickness = thickness;
      const resolving = new Set();
      function resolveBounds(candidate) {
        if (resolving.has(candidate.id)) return null;
        resolving.add(candidate.id);
        let bottom = previousBounds.get(candidate.id)?.bottom ?? 0;
        if (candidate.supportObjectId) {
          const support = objects.get(candidate.supportObjectId);
          const supportBounds = support && resolveBounds(support);
          if (!supportBounds) return null;
          bottom = supportBounds.top;
        }
        resolving.delete(candidate.id);
        return { bottom, top: bottom + (candidate.thickness ?? 4) };
      }
      const nextBounds = new Map();
      for (const candidate of objects.values()) {
        const bounds = resolveBounds(candidate);
        if (!bounds) {
          object.thickness = previousThickness;
          verticalBounds.clear();
          for (const [key, value] of previousBounds) verticalBounds.set(key, value);
          return false;
        }
        nextBounds.set(candidate.id, bounds);
      }
      verticalBounds.clear();
      for (const [key, value] of nextBounds) verticalBounds.set(key, value);
      for (const candidate of objects.values()) {
        if (!canOccupy(candidate, candidate.col, candidate.row, nextBounds.get(candidate.id))) {
          object.thickness = previousThickness;
          verticalBounds.clear();
          for (const [key, value] of previousBounds) verticalBounds.set(key, value);
          return false;
        }
      }
      return true;
    },
    setCollision(id, collision) {
      const object = objects.get(id);
      if (!object || typeof collision !== "boolean" || object.collision === collision) return false;
      if (collision && !canOccupy({ ...object, collision: true }, object.col, object.row, verticalBounds.get(id))) return false;
      object.collision = collision;
      return true;
    },
    clear() {
      objects.clear();
      occupancy.clear();
      verticalBounds.clear();
    },
    rotate(direction) {
      if (direction !== "left" && direction !== "right") return false;
      const rotated = [...objects.values()].map((object) => {
        const col = direction === "left" ? -object.row : object.row;
        const row = direction === "left" ? object.col : -object.col;
        return { ...object, col: col === 0 ? 0 : col, row: row === 0 ? 0 : row };
      });
      objects.clear();
      occupancy.clear();
      for (const object of rotated) {
        objects.set(object.id, object);
        occupy(object);
      }
      return true;
    },
    retainWithinGrid(gridSize) {
      const center = (gridSize - 1) / 2;
      const removed = [];
      for (const object of [...objects.values()]) {
        if (Math.abs(object.col) <= center && Math.abs(object.row) <= center) continue;
        objects.delete(object.id);
        verticalBounds.delete(object.id);
        vacate(object);
        removed.push(object);
      }
      return removed;
    },
    hasAt(col, row) {
      return hasAt(col, row);
    },
    getObjects() {
      return [...objects.values()];
    },
    getDefinition(definitionId, type = "actor") {
      if (definitionId !== actorCubeDefinition.id) return null;
      return type === "actor" ? actorCubeDefinition : defaultCubeDefinition;
    },
  };
}
