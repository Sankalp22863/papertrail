import test from 'node:test';
import assert from 'node:assert/strict';
import {topicGraph, radius, neighbors, place, step, shake, COLORS} from '../src/mindmap-core.js';

const papers = [
  {id: 1, title: 'A', status: 'Read', groups: ['Memory systems', 'Compilers']},
  {id: 2, title: 'B', status: 'To read', groups: ['memory systems', 'Compilers', 'Memory Systems']},
  {id: 3, title: 'C', status: 'Read', groups: ['Robotics']},
  {id: 4, title: 'D', status: 'Reading', groups: []},
];

test('topics merge case-insensitively, count papers once, and keep the sidebar colors', () => {
  const g = topicGraph(papers);
  assert.deepEqual(g.nodes.map(n => [n.name, n.papers, n.read, n.color]), [['Compilers', 2, 1, COLORS[0]], ['Memory systems', 2, 1, COLORS[1]], ['Robotics', 1, 1, COLORS[2]]]);
  assert.deepEqual(g.links.map(l => [l.source, l.target, l.weight]), [['t:compilers', 't:memory systems', 2]]);
});

test('with papers, each tagged paper is a dot linked to each of its topics', () => {
  const g = topicGraph(papers, {withPapers: true});
  assert.equal(g.nodes.filter(n => n.kind === 'paper').length, 3);
  assert.equal(g.links.filter(l => l.kind === 'paper').length, 5);
  assert.ok(g.links.every(l => g.nodes.some(n => n.id === l.source) && g.nodes.some(n => n.id === l.target)));
});

test('bigger topics get bigger circles; neighbors are by shared papers', () => {
  assert.ok(radius({kind: 'topic', papers: 9}) > radius({kind: 'topic', papers: 1}));
  const g = topicGraph(papers);
  assert.deepEqual(neighbors(g, 't:compilers').map(x => [x.node.name, x.weight]), [['Memory systems', 2]]);
  assert.deepEqual(neighbors(g, 't:robotics'), []);
});

test('the simulation stays finite, inside the box, and keeps linked topics closer than unlinked ones', () => {
  const g = topicGraph(papers, {withPapers: true});
  const nodes = place(g.nodes, 800, 500);
  let seed = 1;
  shake(nodes, 9, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 1500; t++) step(nodes, g.links, {width: 800, height: 500, time: t * 16, jiggle: 1});
  for (const n of nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), n.id);
    assert.ok(n.x >= radius(n) - 1e-9 && n.x <= 800 - radius(n) + 1e-9 && n.y >= radius(n) - 1e-9 && n.y <= 500 - radius(n) + 1e-9, n.id);
  }
  const at = id => nodes.find(n => n.id === id), dist = (a, b) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);
  assert.ok(dist('t:compilers', 't:memory systems') < dist('t:compilers', 't:robotics'));
  assert.ok(dist('t:compilers', 't:memory systems') > radius(at('t:compilers')) + radius(at('t:memory systems')), 'circles do not overlap');
});

test('a dragged (fixed) circle stays put; reopening keeps positions', () => {
  const g = topicGraph(papers);
  const nodes = place(g.nodes, 600, 400);
  nodes[0].fixed = true; const {x, y} = nodes[0];
  for (let t = 0; t < 50; t++) step(nodes, g.links, {width: 600, height: 400, time: t});
  assert.deepEqual([nodes[0].x, nodes[0].y], [x, y]);
  const again = place(g.nodes, 600, 400, new Map(nodes.map(n => [n.id, n])));
  assert.equal(again[1].x, nodes[1].x);
});
