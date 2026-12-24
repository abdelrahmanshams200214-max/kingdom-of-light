export interface Vec2 {
  x: number;
  y: number;
}

export interface ProtectedZone {
  x: number;
  y: number;
  radius: number;
}

export interface ChalkBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface ChalkSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  midX: number;
  midY: number;
  length: number;
  angle: number;
}

export interface ChalkStrokeConfig {
  minSegmentLength?: number;
  maxChalkLength?: number;
  minAcceptLength?: number;
  strokeWidth?: number;
  protectedZones?: ProtectedZone[];
  bounds?: ChalkBounds;
}

export interface AddPointResult {
  added: boolean;
  reason?: 'forbidden_zone' | 'too_short' | 'out_of_chalk' | 'out_of_bounds';
  segment?: ChalkSegment;
  totalLength: number;
  remainingChalk: number;
}

export function pointToSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

export class ChalkStrokeBuilder {
  public readonly minSegmentLength: number;
  public readonly maxChalkLength: number;
  public readonly minAcceptLength: number;
  public readonly strokeWidth: number;
  private readonly protectedZones: ProtectedZone[];
  private readonly bounds: ChalkBounds;

  private points: Vec2[] = [];
  private segments: ChalkSegment[] = [];
  private totalLength = 0;

  constructor(config: ChalkStrokeConfig = {}) {
    this.minSegmentLength = config.minSegmentLength ?? 14;
    this.maxChalkLength = config.maxChalkLength ?? 400;
    this.minAcceptLength = config.minAcceptLength ?? 28;
    this.strokeWidth = config.strokeWidth ?? 10;
    this.protectedZones = config.protectedZones ?? [];
    this.bounds = config.bounds ?? { minX: 12, maxX: 348, minY: 96, maxY: 590 };
  }

  public reset(): void {
    this.points = [];
    this.segments = [];
    this.totalLength = 0;
  }

  public isInsideBounds(pt: Vec2): boolean {
    return (
      pt.x >= this.bounds.minX &&
      pt.x <= this.bounds.maxX &&
      pt.y >= this.bounds.minY &&
      pt.y <= this.bounds.maxY
    );
  }

  public isInProtectedZone(pt: Vec2): boolean {
    for (const z of this.protectedZones) {
      if (Math.hypot(pt.x - z.x, pt.y - z.y) <= z.radius) {
        return true;
      }
    }
    return false;
  }

  public segmentHitsProtectedZone(a: Vec2, b: Vec2): boolean {
    for (const z of this.protectedZones) {
      if (pointToSegmentDistance(z, a, b) <= z.radius) {
        return true;
      }
    }
    return false;
  }

  public tryAddPoint(rawPt: Vec2): AddPointResult {
    const pt: Vec2 = { x: Math.round(rawPt.x * 10) / 10, y: Math.round(rawPt.y * 10) / 10 };

    if (!this.isInsideBounds(pt)) {
      return {
        added: false,
        reason: 'out_of_bounds',
        totalLength: this.totalLength,
        remainingChalk: this.getRemainingChalk()
      };
    }

    if (this.isInProtectedZone(pt)) {
      return {
        added: false,
        reason: 'forbidden_zone',
        totalLength: this.totalLength,
        remainingChalk: this.getRemainingChalk()
      };
    }

    if (this.points.length === 0) {
      this.points.push(pt);
      return {
        added: true,
        totalLength: 0,
        remainingChalk: this.maxChalkLength
      };
    }

    const remaining = this.maxChalkLength - this.totalLength;
    if (remaining < 1) {
      return {
        added: false,
        reason: 'out_of_chalk',
        totalLength: this.totalLength,
        remainingChalk: 0
      };
    }

    const prev = this.points[this.points.length - 1];
    const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
    if (dist < this.minSegmentLength) {
      return {
        added: false,
        reason: 'too_short',
        totalLength: this.totalLength,
        remainingChalk: remaining
      };
    }

    let nextPt = pt;
    let segLen = dist;
    if (segLen > remaining) {
      if (remaining < this.minSegmentLength * 0.5) {
        return {
          added: false,
          reason: 'out_of_chalk',
          totalLength: this.totalLength,
          remainingChalk: remaining
        };
      }
      const ratio = remaining / segLen;
      nextPt = {
        x: Math.round((prev.x + (pt.x - prev.x) * ratio) * 10) / 10,
        y: Math.round((prev.y + (pt.y - prev.y) * ratio) * 10) / 10
      };
      segLen = remaining;
    }

    if (this.segmentHitsProtectedZone(prev, nextPt)) {
      return {
        added: false,
        reason: 'forbidden_zone',
        totalLength: this.totalLength,
        remainingChalk: this.getRemainingChalk()
      };
    }

    const segment: ChalkSegment = {
      x1: prev.x,
      y1: prev.y,
      x2: nextPt.x,
      y2: nextPt.y,
      midX: (prev.x + nextPt.x) / 2,
      midY: (prev.y + nextPt.y) / 2,
      length: segLen,
      angle: Math.atan2(nextPt.y - prev.y, nextPt.x - prev.x)
    };

    this.points.push(nextPt);
    this.segments.push(segment);
    this.totalLength = Math.min(this.maxChalkLength, Math.round((this.totalLength + segLen) * 100) / 100);

    return {
      added: true,
      segment,
      totalLength: this.totalLength,
      remainingChalk: this.getRemainingChalk()
    };
  }

  public isAcceptableStroke(): boolean {
    return this.segments.length >= 1 && this.totalLength >= this.minAcceptLength;
  }

  public getPoints(): readonly Vec2[] {
    return this.points;
  }

  public getSegments(): readonly ChalkSegment[] {
    return this.segments;
  }

  public getTotalLength(): number {
    return this.totalLength;
  }

  public getRemainingChalk(): number {
    return Math.max(0, Math.round((this.maxChalkLength - this.totalLength) * 100) / 100);
  }

  public getRemainingRatio(): number {
    return Math.max(0, Math.min(1, this.getRemainingChalk() / this.maxChalkLength));
  }
}
