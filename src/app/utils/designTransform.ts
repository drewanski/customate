import { DesignElement } from '../types/design';

/** Move a decal along its surface plane, in world-space units. */
export function nudgeDesignElementOnSurface(
  element: DesignElement,
  horizontal: number,
  vertical: number,
  step: number,
): DesignElement {
  if (!element.normal || element.locked) return element;

  const normal = element.normal;
  const normalLength = Math.hypot(normal.x, normal.y, normal.z) || 1;
  const nx = normal.x / normalLength;
  const ny = normal.y / normalLength;
  const nz = normal.z / normalLength;
  const fallback = Math.abs(ny) > 0.9
    ? { x: 1, y: 0, z: 0 }
    : { x: 0, y: 1, z: 0 };

  const ux = fallback.y * nz - fallback.z * ny;
  const uy = fallback.z * nx - fallback.x * nz;
  const uz = fallback.x * ny - fallback.y * nx;
  const uLength = Math.hypot(ux, uy, uz) || 1;
  const u = { x: ux / uLength, y: uy / uLength, z: uz / uLength };
  const v = {
    x: ny * u.z - nz * u.y,
    y: nz * u.x - nx * u.z,
    z: nx * u.y - ny * u.x,
  };
  const position = {
    x: element.position.x + (u.x * horizontal + v.x * vertical) * step,
    y: element.position.y + (u.y * horizontal + v.y * vertical) * step,
    z: (element.position.z ?? 0) + (u.z * horizontal + v.z * vertical) * step,
  };

  return { ...element, position, positionOrigin: position };
}
