export interface SocketPoint {
  index: number;
  x: number;
  y: number;
}

export type ChainRole = 'clinic' | 'reserve';

export interface ChainEdge {
  id: string;
  startSocket: number;
  endSocket: number;
  role?: ChainRole;
}

export interface CrossingAnalysis {
  totalCrossings: number;
  crossedChainIds: Set<string>;
  crossingPairs: Array<[string, string]>;
  clinicCrossed: boolean;
}

export interface ClinicPreservationResult {
  allUntangled: boolean;
  clinicUntangled: boolean;
  withinMoveTarget: boolean;
  clinicPreserved: boolean;
}

export interface SocketSwapResult {
  swapped: boolean;
  chains: ChainEdge[];
}

export function computeSocketPositions(
  socketCount: number,
  centerX: number,
  centerY: number,
  radius: number
): SocketPoint[] {
  const sockets: SocketPoint[] = [];
  for (let i = 0; i < socketCount; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / socketCount;
    sockets.push({
      index: i,
      x: Math.round((centerX + Math.cos(angle) * radius) * 100) / 100,
      y: Math.round((centerY + Math.sin(angle) * radius) * 100) / 100
    });
  }
  return sockets;
}

function crossOrientation(
  p: { x: number; y: number },
  q: { x: number; y: number },
  r: { x: number; y: number }
): number {
  const val = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
  if (Math.abs(val) < 1e-7) return 0;
  return val > 0 ? 1 : -1;
}

export function segmentsStrictlyIntersect(
  a1: { x: number; y: number },
  a2: { x: number; y: number },
  b1: { x: number; y: number },
  b2: { x: number; y: number }
): boolean {
  const o1 = crossOrientation(a1, a2, b1);
  const o2 = crossOrientation(a1, a2, b2);
  const o3 = crossOrientation(b1, b2, a1);
  const o4 = crossOrientation(b1, b2, a2);

  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
}

export function analyzeChainCrossings(
  chains: readonly ChainEdge[],
  sockets: readonly SocketPoint[]
): CrossingAnalysis {
  const crossedChainIds = new Set<string>();
  const crossingPairs: Array<[string, string]> = [];

  for (let i = 0; i < chains.length; i++) {
    for (let j = i + 1; j < chains.length; j++) {
      const c1 = chains[i];
      const c2 = chains[j];

      // Ignore chains that share a socket endpoint
      if (
        c1.startSocket === c2.startSocket ||
        c1.startSocket === c2.endSocket ||
        c1.endSocket === c2.startSocket ||
        c1.endSocket === c2.endSocket
      ) {
        continue;
      }

      const p1 = sockets[c1.startSocket];
      const p2 = sockets[c1.endSocket];
      const q1 = sockets[c2.startSocket];
      const q2 = sockets[c2.endSocket];
      if (!p1 || !p2 || !q1 || !q2) continue;

      if (segmentsStrictlyIntersect(p1, p2, q1, q2)) {
        crossedChainIds.add(c1.id);
        crossedChainIds.add(c2.id);
        crossingPairs.push([c1.id, c2.id]);
      }
    }
  }

  const clinicCrossed = chains.some(
    (c) => c.role === 'clinic' && crossedChainIds.has(c.id)
  );

  return {
    totalCrossings: crossingPairs.length,
    crossedChainIds,
    crossingPairs,
    clinicCrossed
  };
}

/**
 * Evaluates whether the Astral clinic chain (`role: 'clinic'`) was preserved cleanly
 * without crossing and within `movesTarget`.
 * NOTE: Exceeding `movesTarget` NEVER blocks winning `w3_mg1`; it only determines
 * whether `w3_mg1_clinic_preserved` is recorded as `true`.
 */
export function evaluateClinicPreservation(
  chains: readonly ChainEdge[],
  sockets: readonly SocketPoint[],
  movesUsed: number,
  movesTarget: number
): ClinicPreservationResult {
  const analysis = analyzeChainCrossings(chains, sockets);
  const allUntangled = analysis.totalCrossings === 0;
  const clinicUntangled = !analysis.clinicCrossed;
  const withinMoveTarget = movesUsed <= movesTarget;

  return {
    allUntangled,
    clinicUntangled,
    withinMoveTarget,
    clinicPreserved: allUntangled && clinicUntangled && withinMoveTarget
  };
}

export function swapSocketEndpoints(
  chains: readonly ChainEdge[],
  fromSocket: number,
  toSocket: number
): SocketSwapResult {
  if (fromSocket === toSocket) {
    return { swapped: false, chains: chains.map((c) => ({ ...c })) };
  }

  const next = chains.map((c) => ({ ...c }));

  type EndpointRef = { chainIndex: number; field: 'startSocket' | 'endSocket' };
  let fromRef: EndpointRef | null = null;
  let toRef: EndpointRef | null = null;

  for (let i = 0; i < next.length; i++) {
    if (next[i].startSocket === fromSocket) fromRef = { chainIndex: i, field: 'startSocket' };
    else if (next[i].endSocket === fromSocket) fromRef = { chainIndex: i, field: 'endSocket' };

    if (next[i].startSocket === toSocket) toRef = { chainIndex: i, field: 'startSocket' };
    else if (next[i].endSocket === toSocket) toRef = { chainIndex: i, field: 'endSocket' };
  }

  if (!fromRef) {
    return { swapped: false, chains: next };
  }

  // Prevent collapsing a chain onto itself (fromSocket and toSocket are the two ends of the SAME chain)
  if (toRef && toRef.chainIndex === fromRef.chainIndex) {
    return { swapped: false, chains: next };
  }

  // Swap if target socket is occupied by another chain, otherwise move cleanly into empty socket
  next[fromRef.chainIndex][fromRef.field] = toSocket;
  if (toRef) {
    next[toRef.chainIndex][toRef.field] = fromSocket;
  }

  return { swapped: true, chains: next };
}
