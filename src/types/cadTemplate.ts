export type CadPlacementMode = 'FULL_FRAME' | 'TITLE_BLOCK_ONLY';

export type CadPrimitive =
  | {
      kind: 'LINE';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      colorIndex?: number;
      lineType?: string;
    }
  | {
      kind: 'POLYLINE';
      points: Array<{ x: number; y: number; bulge?: number }>;
      closed: boolean;
      constantWidth?: number;
      colorIndex?: number;
      lineType?: string;
    }
  | {
      kind: 'CIRCLE';
      cx: number;
      cy: number;
      r: number;
      colorIndex?: number;
    }
  | {
      kind: 'ARC';
      cx: number;
      cy: number;
      r: number;
      startDeg: number;
      endDeg: number;
      colorIndex?: number;
    }
  | {
      kind: 'TEXT';
      x: number;
      y: number;
      height: number;
      text: string;
      rotationDeg?: number;
      hAlign?: 'LEFT' | 'CENTER' | 'RIGHT';
      vAlign?: 'BOTTOM' | 'MIDDLE' | 'TOP';
      maxWidth?: number;
      attribTag?: string;
      colorIndex?: number;
    }
  | {
      kind: 'SOLID';
      points: Array<{ x: number; y: number }>;
      colorIndex?: number;
    };

export interface CadTitleBlockTemplate {
  id: string;
  fileName: string;
  sourceFormat: 'DWG' | 'DXF';
  uploadedAt: string;
  placementMode: CadPlacementMode;
  enabled: boolean;
  stampSheetBadge: boolean;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
  primitives: CadPrimitive[];
  detectedTags: string[];
  stats: {
    entityCount: number;
    blockCount: number;
    textCount: number;
  };
}
