/**
 * Deterministic directed graph model used during Sugiyama layering and coordinate
 * assignment. Tracks `sequence`, boundary `attach`, and virtual `dummy` edges.
 */
import { compareStrings } from '../utils';

export type EdgeKind = 'sequence' | 'attach' | 'dummy';

export interface GraphNode {
  id: string;
  data: any;
  order?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  data: any;
  order?: number;
  kind: EdgeKind;
}

export function isAttachEdge(edge: { kind: EdgeKind }): boolean {
  return edge.kind === 'attach';
}

/**
 * Directed graph whose node and edge accessors return deterministically sorted lists
 * ordered by insertion `order` (default 0) and then lexicographically by `id`.
 */
export class DirectedGraph {
  private nodes: Map<string, GraphNode> = new Map();
  private edges: Map<string, GraphEdge> = new Map();
  private outgoing: Map<string, GraphEdge[]> = new Map();
  private incoming: Map<string, GraphEdge[]> = new Map();

  public addNode(id: string, data: any, order?: number): void {
    if (!this.nodes.has(id)) {
      this.nodes.set(id, { id, data, order });
      this.outgoing.set(id, []);
      this.incoming.set(id, []);
    }
  }

  public addEdge(edge: GraphEdge): void {
    if (this.edges.has(edge.id)) {
      throw new Error(`Duplicate edge id: ${edge.id}`);
    }
    const fullEdge: GraphEdge = {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      data: edge.data,
      order: edge.order ?? 0,
      kind: edge.kind,
    };
    this.edges.set(fullEdge.id, fullEdge);

    const outList = this.outgoing.get(fullEdge.source) || [];
    outList.push(fullEdge);
    this.outgoing.set(fullEdge.source, outList);

    const inList = this.incoming.get(fullEdge.target) || [];
    inList.push(fullEdge);
    this.incoming.set(fullEdge.target, inList);
  }

  public getNode(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  public getNodes(): GraphNode[] {
    return Array.from(this.nodes.values()).sort((a, b) => {
      const oA = a.order ?? 0;
      const oB = b.order ?? 0;
      if (oA !== oB) {
        return oA - oB;
      }
      return compareStrings(a.id, b.id);
    });
  }

  public getEdges(): GraphEdge[] {
    // Edge order is always defined here: addEdge defaults it to 0.
    return Array.from(this.edges.values()).sort((a, b) => {
      if (a.order !== b.order) {
        return a.order! - b.order!;
      }
      return compareStrings(a.id, b.id);
    });
  }

  public outEdges(nodeId: string): GraphEdge[] {
    const list = this.outgoing.get(nodeId) || [];
    return [...list].sort((a, b) => {
      if (a.order !== b.order) {
        return a.order! - b.order!;
      }
      return compareStrings(a.id, b.id);
    });
  }

  public inEdges(nodeId: string): GraphEdge[] {
    const list = this.incoming.get(nodeId) || [];
    return [...list].sort((a, b) => {
      if (a.order !== b.order) {
        return a.order! - b.order!;
      }
      return compareStrings(a.id, b.id);
    });
  }
}
