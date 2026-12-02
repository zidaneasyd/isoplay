/**
 * Returns the highest support level a jump can reach without crossing the
 * nearest overhead platform. Returns null when there is no room to jump.
 */
export function getJumpAirborneSupport(supportHeight, objectThickness, overheadPlatformBottoms, maxJumpHeight = 3) {
  const nearestCeiling = overheadPlatformBottoms.length
    ? Math.min(...overheadPlatformBottoms) - objectThickness
    : Infinity;
  const airborneSupport = Math.min(supportHeight + maxJumpHeight, nearestCeiling);
  return airborneSupport > supportHeight ? airborneSupport : null;
}
