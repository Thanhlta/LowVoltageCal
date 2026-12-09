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

export interface CadRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CadFieldKey =
  | 'SHEET_TITLE'
  | 'SHEET_NO'
  | 'PROJECT'
  | 'ITEM'
  | 'OWNER'
  | 'DATE'
  | 'SCALE'
  | 'DESIGNER';

/** Ô tự điền nhận diện từ nhãn trong khung tên (khung không có Attribute) */
export interface CadTemplateField {
  key: CadFieldKey;
  labelText: string;
  /** Vị trí chữ giá trị (canh giữa theo chiều cao, canh trái) trong hệ tọa độ khung đã chuẩn hóa */
  x: number;
  y: number;
  height: number;
  maxWidth: number;
  hAlign: 'LEFT';
  enabled: boolean;
  /** Ô đã có sẵn nội dung trong file mẫu (mặc định không điền đè) */
  occupied: boolean;
  /** Chỉ số các chữ có sẵn trong ô — ẩn đi khi bật điền đè */
  occupiedBy?: number[];
}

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
  /** Viền ngoài khung (FULL_FRAME) */
  frameRect?: CadRect;
  /** Dải / góc khung tên */
  titleBlockRect?: CadRect;
  /** Vùng vẽ khả dụng cho sơ đồ */
  drawingArea?: CadRect;
  /** Ô nhãn tự điền */
  fields?: CadTemplateField[];
  /** Số dòng chữ VNI đã chuyển sang Unicode */
  vniConvertedCount?: number;
  stats: {
    entityCount: number;
    blockCount: number;
    textCount: number;
  };
}
