export const DEFAULT_PLATFORM_THICKNESS_PX = 8;

export function createPlatformModel() {
  const platforms = new Map();
  let nextId = 1;

  function overlapsAt(platform, col, row, airLevel = platform.airLevel, thickness = platform.thickness) {
    const bottom = airLevel;
    const top = bottom + thickness / DEFAULT_PLATFORM_THICKNESS_PX;
    return [...platforms.values()].some((other) => {
      if (other.id === platform.id || other.col !== col || other.row !== row) return false;
      const otherTop = other.airLevel + other.thickness / DEFAULT_PLATFORM_THICKNESS_PX;
      return bottom < otherTop && other.airLevel < top;
    });
  }

  function getAt(col, row) {
    return [...platforms.values()]
      .filter((platform) => platform.col === col && platform.row === row)
      .sort((a, b) => (b.airLevel + b.thickness / DEFAULT_PLATFORM_THICKNESS_PX)
        - (a.airLevel + a.thickness / DEFAULT_PLATFORM_THICKNESS_PX))[0] ?? null;
  }

  function store(platform) {
    const thickness = platform?.thickness ?? DEFAULT_PLATFORM_THICKNESS_PX;
    const airLevel = platform?.airLevel ?? 1;
    if (!platform || typeof platform.id !== "string"
      || !Number.isInteger(platform.col) || !Number.isInteger(platform.row)
      || !Number.isInteger(thickness) || thickness < DEFAULT_PLATFORM_THICKNESS_PX
      || thickness > 255 * DEFAULT_PLATFORM_THICKNESS_PX
      || thickness % DEFAULT_PLATFORM_THICKNESS_PX !== 0
      || !Number.isInteger(airLevel) || airLevel < 0 || airLevel > 255
      || platforms.has(platform.id) || overlapsAt(platform, platform.col, platform.row, airLevel, thickness)) return false;
    platforms.set(platform.id, { ...platform, thickness, airLevel });
    const match = /^platform-(\d+)$/.exec(platform.id);
    if (match) nextId = Math.max(nextId, Number(match[1]) + 1);
    return true;
  }

  return {
    addAt(col, row, thickness = DEFAULT_PLATFORM_THICKNESS_PX, airLevel = 1) {
      const platform = { id: `platform-${nextId++}`, col, row, thickness, airLevel };
      return store(platform) ? platforms.get(platform.id) : null;
    },
    restore: store,
    remove(id) {
      const platform = platforms.get(id);
      if (!platform) return null;
      platforms.delete(id);
      return platform;
    },
    move(id, col, row) {
      const platform = platforms.get(id);
      if (!platform || !Number.isInteger(col) || !Number.isInteger(row)
        || (platform.col === col && platform.row === row)
        || overlapsAt(platform, col, row)) return false;
      platform.col = col;
      platform.row = row;
      return true;
    },
    getAt,
    setThickness(id, thickness) {
      const platform = platforms.get(id);
      if (!platform || !Number.isInteger(thickness) || thickness < DEFAULT_PLATFORM_THICKNESS_PX
        || thickness > 255 * DEFAULT_PLATFORM_THICKNESS_PX
        || thickness % DEFAULT_PLATFORM_THICKNESS_PX !== 0 || platform.thickness === thickness
        || overlapsAt(platform, platform.col, platform.row, platform.airLevel, thickness)) return false;
      platform.thickness = thickness;
      return true;
    },
    setAirLevel(id, airLevel) {
      const platform = platforms.get(id);
      if (!platform || !Number.isInteger(airLevel) || airLevel < 0 || airLevel > 255
        || platform.airLevel === airLevel
        || overlapsAt(platform, platform.col, platform.row, airLevel, platform.thickness)) return false;
      platform.airLevel = airLevel;
      return true;
    },
    hasAt(col, row) { return getAt(col, row) !== null; },
    getPlatforms() { return [...platforms.values()]; },
    clear() { platforms.clear(); },
    rotate(direction) {
      if (direction !== "left" && direction !== "right") return false;
      for (const platform of platforms.values()) {
        const col = direction === "left" ? -platform.row : platform.row;
        const row = direction === "left" ? platform.col : -platform.col;
        platform.col = col === 0 ? 0 : col;
        platform.row = row === 0 ? 0 : row;
      }
      return true;
    },
    retainWithinGrid(gridSize) {
      const center = (gridSize - 1) / 2;
      const removed = [];
      for (const platform of [...platforms.values()]) {
        if (Math.abs(platform.col) <= center && Math.abs(platform.row) <= center) continue;
        platforms.delete(platform.id);
        removed.push(platform);
      }
      return removed;
    },
  };
}
