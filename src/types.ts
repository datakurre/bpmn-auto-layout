/**
 * Shared public TypeScript types for geometry (`Point`, `Bounds`, `ElementDimension`),
 * layout configuration (`AutoLayoutOptions`), quality scoring (`DiagramQualityScore`),
 * and diagnostics (`LayoutWarning`, `LayoutWarningCode`).
 */
export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElementDimension {
  width: number;
  height: number;
}

export interface AutoLayoutOptions {
  /**
   * Grid channel spacing between nodes. Defaults to 60.
   */
  gridSpacing?: number;

  /**
   * Whether to allow invalid sequence flows (e.g. cross-container or unresolvable endpoints)
   * without throwing an error. Defaults to false.
   */
  lenientFlowValidation?: boolean;

  /**
   * Additional Moddle extensions to register.
   */
  moddleExtensions?: Record<string, any>;

  /**
   * Maximum width budget before wrapping flow nodes onto multiple rows.
   */
  widthBudget?: number;

  /**
   * Whether to align all terminal end events to the maximum rank in their scope.
   * Defaults to false.
   */
  alignEndEvents?: boolean;

  /**
   * Whether activities (tasks, call activities) may be stretched beyond the
   * default bpmn-js size (100x80) to fit long labels. Defaults to false.
   */
  fitActivityLabels?: boolean;

  /**
   * When `fitActivityLabels` is enabled, whether every activity (task, call
   * activity) gets the same size: the smallest box that fits the longest label
   * in the diagram. When false, each activity is sized to its own label.
   * Has no effect when `fitActivityLabels` is false (all activities stay
   * 100x80). Defaults to true.
   */
  normalizeActivitySizes?: boolean;

  /**
   * The uniform activity size, resolved from `fitActivityLabels` and
   * `normalizeActivitySizes` by the layout engine for each diagram. Not meant
   * to be set by callers.
   * @internal
   */
  activityDimensions?: ElementDimension;
}

export interface HardViolations {
  shapeOverlaps: number;
  edgeShapeCrossings: number;
  nonOrthogonalSegments: number;
}

export interface QualityMetrics {
  totalBends: number;
  totalEdgeLength: number;
  edgeCrossings: number;
  collinearEdgeOverlaps: number;
}

export interface ContainerCompactness {
  id: string;
  elementId: string;
  width: number;
  height: number;
  area: number;
  aspectRatio: number;
  densityRatio: number;
}

export interface CompactnessMetrics {
  width: number;
  height: number;
  area: number;
  aspectRatio: number;
  densityRatio: number;
  containers: ContainerCompactness[];
}

export interface DiagramQualityScore {
  hardViolations: HardViolations;
  metrics: QualityMetrics;
  compactness: CompactnessMetrics;
  isValid: boolean;
}

export type { LayoutWarning, LayoutWarningCode } from './layout-warnings';
