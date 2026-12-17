export interface DesignElement {
  id: string;
  type: 'text' | 'image' | 'icon';
  content: string;
  position: { x: number; y: number; z?: number };
  /** Normalized coordinates on the flat print area, used by the 2D editor. */
  flatPosition?: { x: number; y: number };
  /** Bumped when a user drags this layer in the flat editor. */
  flatPositionRevision?: number;
  surface?: 'front' | 'back' | 'left' | 'right' | 'wrap' | 'top';
  placement?: string;
  scale: number;
  rotation: number;
  color: string;
  font?: string;
  opacity: number;
  aspectRatio?: number;
  stroke?: number;
  strokeColor?: string;
  shadow?: number;
  shadowColor?: string;
  letterSpacing?: number;
  flipX?: boolean;
  flipY?: boolean;
  normal?: { x: number; y: number; z: number };
  /** Stable anchor used by the sidebar's surface-relative position sliders. */
  positionOrigin?: { x: number; y: number; z: number };
  meshName?: string;
  /** When true, the decal is excluded from rendering (toggled from the Layers panel). */
  hidden?: boolean;
  /** Prevent gizmo selection / pose changes when locked. */
  locked?: boolean;
}
