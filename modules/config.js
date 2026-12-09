const MIN_GRID = 9;
    const MAX_GRID = 999;
    // Batas elevasi untuk pengeditan terrain. Renderer memakai rentang dinamis
    // dan menyimpan nilai Uint8 (0..255), termasuk objek di atas terrain.
    const MAX_ELEVATION = 32;
    const MAX_STORED_ELEVATION = 255;
    const ELEVATION_MASK_WORDS = (MAX_STORED_ELEVATION >>> 5) + 1;
    const TILE_WIDTH = 64;
    const TILE_HEIGHT = 32;
    const ELEVATION_HEIGHT = 8;

    const HW = TILE_WIDTH >> 1;  // 32px
    const HH = TILE_HEIGHT >> 1; // 16px

    const MIN_ZOOM = 0.20;
    const MAX_ZOOM = 8.0;
    const RESIZE_REPEAT_INTERVAL_MS = 75;

    const MAX_UNDO_ENTRIES = 64;
    const MAX_UNDO_BYTES = 32 * 1024 * 1024; // 32 MB

export { MIN_GRID, MAX_GRID, MAX_ELEVATION, MAX_STORED_ELEVATION, ELEVATION_MASK_WORDS, TILE_WIDTH, TILE_HEIGHT, ELEVATION_HEIGHT, HW, HH, MIN_ZOOM, MAX_ZOOM, RESIZE_REPEAT_INTERVAL_MS, MAX_UNDO_ENTRIES, MAX_UNDO_BYTES };
