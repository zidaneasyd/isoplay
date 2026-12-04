import { elevationStep, gridToScreen, tileH, tileW } from "../core/isometric.js";

function drawFace(context, points, color, outline, strokeWidth) {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) context.lineTo(point.x, point.y);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  if (outline) {
    context.strokeStyle = outline;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
}

function getCubeGeometry(width, height, object, definition, getTileHeight) {
  const position = gridToScreen(object.col, object.row);
  const centerX = width / 2 + position.x;
  const baseCenterY = height / 2 + position.y - getTileHeight(object.col, object.row) * elevationStep;
  const heightLevels = Number.isInteger(object.thickness) ? object.thickness : definition.heightLevels;
  const topCenterY = baseCenterY - heightLevels * elevationStep;
  const halfWidth = tileW / 2;
  const halfHeight = tileH / 2;

  const topNorth = { x: centerX, y: topCenterY - halfHeight };
  const topEast = { x: centerX + halfWidth, y: topCenterY };
  const topSouth = { x: centerX, y: topCenterY + halfHeight };
  const topWest = { x: centerX - halfWidth, y: topCenterY };
  const baseEast = { x: centerX + halfWidth, y: baseCenterY };
  const baseSouth = { x: centerX, y: baseCenterY + halfHeight };
  const baseWest = { x: centerX - halfWidth, y: baseCenterY };

  return {
    centerX,
    topNorth,
    right: [topEast, topSouth, baseSouth, baseEast],
    left: [topSouth, topWest, baseWest, baseSouth],
    top: [topNorth, topEast, topSouth, topWest],
    silhouette: [topNorth, topEast, baseEast, baseSouth, baseWest, topWest],
  };
}

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const cross = (point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x);
    const withinSegment = point.x >= Math.min(a.x, b.x) - 1
      && point.x <= Math.max(a.x, b.x) + 1
      && point.y >= Math.min(a.y, b.y) - 1
      && point.y <= Math.max(a.y, b.y) + 1;
    if (Math.abs(cross) < 1 && withinSegment) return true;
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function drawCubeObject(context, width, height, object, definition, {
  getTileHeight = () => 0,
  strokeWidth = 1,
} = {}) {
  if (!object || !definition) return false;

  const geometry = getCubeGeometry(width, height, object, definition, getTileHeight);
  drawFace(context, geometry.right, definition.colors.right, definition.colors.outline, strokeWidth);
  drawFace(context, geometry.left, definition.colors.left, definition.colors.outline, strokeWidth);
  drawFace(context, geometry.top, definition.colors.top, definition.colors.outline, strokeWidth);
  return true;
}

export function drawCubeObjectWireframe(context, width, height, object, definition, {
  getTileHeight = () => 0,
  strokeWidth = 1,
  strokeColor = "#60a5fa",
} = {}) {
  if (!object || !definition) return false;
  const geometry = getCubeGeometry(width, height, object, definition, getTileHeight);
  context.beginPath();
  for (const face of [geometry.left, geometry.right, geometry.top]) {
    context.moveTo(face[0].x, face[0].y);
    for (const point of face.slice(1)) context.lineTo(point.x, point.y);
    context.closePath();
  }
  context.strokeStyle = strokeColor;
  context.lineWidth = strokeWidth;
  context.lineJoin = "round";
  context.stroke();
  return true;
}

export function isPointOnCubeObject(point, width, height, object, definition, {
  getTileHeight = () => 0,
} = {}) {
  if (!point || !object || !definition) return false;
  const geometry = getCubeGeometry(width, height, object, definition, getTileHeight);
  return [geometry.top, geometry.right, geometry.left].some((face) => pointInPolygon(point, face));
}

export function drawCubeObjectSelection(context, width, height, object, definition, {
  getTileHeight = () => 0,
  strokeWidth = 1,
  strokeColor = "#60a5fa",
  name = "",
  nameSize = 11 * strokeWidth,
} = {}) {
  if (!object || !definition) return false;
  const geometry = getCubeGeometry(width, height, object, definition, getTileHeight);
  context.beginPath();
  context.moveTo(geometry.silhouette[0].x, geometry.silhouette[0].y);
  for (const point of geometry.silhouette.slice(1)) context.lineTo(point.x, point.y);
  context.closePath();
  context.strokeStyle = "#60a5fa";
  context.lineWidth = strokeWidth;
  context.lineJoin = "round";
  context.stroke();

  if (name && typeof context.fillText === "function") {
    context.fillStyle = "#bfdbfe";
    context.font = `${nameSize}px system-ui, -apple-system, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "bottom";
    context.fillText(name, geometry.centerX, geometry.topNorth.y - 7 * strokeWidth);
  }
  return true;
}
