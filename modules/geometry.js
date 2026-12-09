import { HW, HH, ELEVATION_HEIGHT } from "./config.js";

export function computeVisibleFrustum({ panX, panY, zoom, viewportW, viewportH, originX, originY, currentMaxHeight, gridSize }) {
      const worldLeft = -panX / zoom;
      const worldRight = (viewportW - panX) / zoom;
      const worldTop = -panY / zoom;
      const worldBottom = (viewportH - panY) / zoom;

      const dMin = (worldLeft - originX) / HW - 1;
      const dMax = (worldRight - originX) / HW + 1;
      const sMin = (worldTop - originY) / HH - 1;
      const sMax = (worldBottom - originY + currentMaxHeight * ELEVATION_HEIGHT) / HH + 1;

      const rMin = Math.max(0, Math.floor((sMin + dMin) * 0.5));
      const rMax = Math.min(gridSize - 1, Math.ceil((sMax + dMax) * 0.5));
      const cMin = Math.max(0, Math.floor((sMin - dMax) * 0.5));
      const cMax = Math.min(gridSize - 1, Math.ceil((sMax - dMin) * 0.5));

      const hasVisible = rMin <= rMax && cMin <= cMax;
      const visibleCount = hasVisible ? (rMax - rMin + 1) * (cMax - cMin + 1) : 0;

      return { rMin, rMax, cMin, cMax, hasVisible, visibleCount };
    }

export function screenToWorld(clientX, clientY, panX, panY, zoom) {
      return {
        x: (clientX - panX) / zoom,
        y: (clientY - panY) / zoom
      };
    }

    export function projectToGridClamped(wx, wy, { originX, originY, gridSize, HW, HH }) {
      const u = 0.5 * ((wx - originX) / HW + (wy - originY) / HH);
      const v = 0.5 * ((wy - originY) / HH - (wx - originX) / HW);
      return {
        r: Math.max(0, Math.min(gridSize - 1, Math.floor(u))),
        c: Math.max(0, Math.min(gridSize - 1, Math.floor(v)))
      };
    }

export function pickTile(wx, wy, { gridSize, originX, originY, currentMaxHeight, heightMap }) {
      let picked = null;
      let bestDepth = -1;

      const u0 = 0.5 * ((wx - originX) / HW + (wy - originY) / HH);
      const v0 = 0.5 * ((wy - originY) / HH - (wx - originX) / HW);
      const reach = 0.25 * currentMaxHeight + 1.5;
      const uvDiff = v0 - u0;

      const rMin = Math.max(0, Math.floor(u0 - 1.5));
      const rMax = Math.min(gridSize - 1, Math.ceil(u0 + reach));

      for (let r = rMin; r <= rMax; r++) {
        const diagC = r + uvDiff;
        const cMin = Math.max(0, Math.floor(diagC - 1.5));
        const cMax = Math.min(gridSize - 1, Math.ceil(diagC + 1.5));
        const rowBase = r * gridSize;

        for (let c = cMin; c <= cMax; c++) {
          const depth = r + c;
          if (depth < bestDepth) continue;

          const h = heightMap[rowBase + c];
          const cx = originX + (r - c) * HW;
          const topY = originY + depth * HH - h * ELEVATION_HEIGHT;
          const dx = Math.abs(wx - cx) / HW;
          const dy = Math.abs(wy - (topY + HH)) / HH;
          if (dx + dy <= 1) {
            bestDepth = depth;
            picked = { r, c };
            continue;
          }

          if (h > 0 && wx >= cx - HW && wx <= cx + HW) {
            const wallHeight = h * ELEVATION_HEIGHT;
            const upperEdgeY = topY + HH + (1 - Math.abs(wx - cx) / HW) * HH;
            if (wy >= upperEdgeY && wy <= upperEdgeY + wallHeight) {
              bestDepth = depth;
              picked = { r, c };
            }
          }
        }
      }
      return picked;
    }
