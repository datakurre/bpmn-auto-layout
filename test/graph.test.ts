import { describe, it, expect } from 'vitest';
import { DirectedGraph, isAttachEdge } from '../src/graph/graph';
import { assignCoordinates } from '../src/graph/coordinate-assignment';

describe('DirectedGraph', () => {
  it('throws when adding an edge whose id already exists', () => {
    const graph = new DirectedGraph();
    graph.addNode('A', null);
    graph.addNode('B', null);
    graph.addNode('C', null);
    graph.addEdge({ id: 'e1', source: 'A', target: 'B', data: null, kind: 'sequence' });

    expect(() =>
      graph.addEdge({ id: 'e1', source: 'A', target: 'C', data: null, kind: 'sequence' })
    ).toThrow('Duplicate edge id: e1');
  });

  it('orders tied nodes and edges deterministically by code-point order', () => {
    const graph = new DirectedGraph();
    graph.addNode('a_lower', null, 0);
    graph.addNode('_under', null, 0);
    graph.addNode('B_upper', null, 0);
    graph.addNode('A_upper', null, 0);

    // ASCII code points: 'A' (65) < 'B' (66) < '_' (95) < 'a' (97)
    expect(graph.getNodes().map((n) => n.id)).toEqual(['A_upper', 'B_upper', '_under', 'a_lower']);
  });
});

describe('isAttachEdge', () => {
  it('is true only for edges whose kind is attach', () => {
    expect(isAttachEdge({ kind: 'attach' })).toBe(true);
    expect(isAttachEdge({ kind: 'sequence' })).toBe(false);
    expect(isAttachEdge({ kind: 'dummy' })).toBe(false);
  });
});

describe('assignCoordinates edge cases', () => {
  it('returns an empty bounds map without NaN when graph has no nodes', () => {
    const graph = new DirectedGraph();
    const bounds = assignCoordinates(graph, new Map());
    expect(bounds.size).toBe(0);
  });

  it('handles wrapped rows with empty intermediate ranks without producing NaN', () => {
    const graph = new DirectedGraph();
    graph.addNode('N0', { $type: 'bpmn:Task' }, 0);
    graph.addNode('N3', { $type: 'bpmn:Task' }, 1);
    // Ranks 1 and 2 have no nodes; small widthBudget puts empty ranks on their own row.
    const ranks = new Map([
      ['N0', 0],
      ['N3', 3],
    ]);

    const bounds = assignCoordinates(graph, ranks, { widthBudget: 120 });
    for (const b of bounds.values()) {
      expect(Number.isFinite(b.x)).toBe(true);
      expect(Number.isFinite(b.y)).toBe(true);
    }
  });

  it('breaks rank collisions deterministically between dummy and real nodes and tied IDs', () => {
    const graph = new DirectedGraph();
    graph.addNode('Start', { $type: 'bpmn:StartEvent' }, 0);
    graph.addNode('Real_B', { $type: 'bpmn:Task' }, 0);
    graph.addNode('Real_A', { $type: 'bpmn:Task' }, 0);
    graph.addNode('_dummy_1', { $type: '__dummy__', isDummy: true }, 0);
    graph.addNode('End', { $type: 'bpmn:EndEvent' }, 0);
    graph.addEdge({ id: 'e_in', source: 'Start', target: '_dummy_1', data: null, kind: 'dummy' });
    graph.addEdge({ id: 'e_out', source: '_dummy_1', target: 'End', data: null, kind: 'dummy' });

    const ranks = new Map([
      ['Start', 0],
      ['Real_B', 1],
      ['Real_A', 1],
      ['_dummy_1', 1],
      ['End', 2],
    ]);

    const bounds = assignCoordinates(graph, ranks);
    // Dummy sorts first to hold its corridor, then Real_A before Real_B by code-point id.
    expect(bounds.get('_dummy_1')!.y).toBeLessThan(bounds.get('Real_A')!.y);
    expect(bounds.get('Real_A')!.y).toBeLessThan(bounds.get('Real_B')!.y);
  });
});
