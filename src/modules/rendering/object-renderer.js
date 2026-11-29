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

export function drawCubeObject(context, width, height, object, definition, {
  getTileHeight = () => 0,
  strokeWidth = 1,
} = {}) {
  if (!object || !definition) return false;

  const position = gridToScreen(object.col, object.row);
  const centerX = width / 2 + position.x;
  const baseCenterY = height / 2 + position.y - getTileHeight(object.col, object.row) * elevationStep;
  const topCenterY = baseCenterY - definition.heightLevels * elevationStep;
  const halfWidth = tileW / 2;
  const halfHeight = tileH / 2;

  const topNorth = { x: centerX, y: topCenterY - halfHeight };
  const topEast = { x: centerX + halfWidth, y: topCenterY };
  const topSouth = { x: centerX, y: topCenterY + halfHeight };
  const topWest = { x: centerX - halfWidth, y: topCenterY };
  const baseEast = { x: centerX + halfWidth, y: baseCenterY };
  const baseSouth = { x: centerX, y: baseCenterY + halfHeight };
  const baseWest = { x: centerX - halfWidth, y: baseCenterY };

  drawFace(context, [topEast, topSouth, baseSouth, baseEast], definition.colors.right, definition.colors.outline, strokeWidth);
  drawFace(context, [topSouth, topWest, baseWest, baseSouth], definition.colors.left, definition.colors.outline, strokeWidth);
  drawFace(context, [topNorth, topEast, topSouth, topWest], definition.colors.top, definition.colors.outline, strokeWidth);
  return true;
}
