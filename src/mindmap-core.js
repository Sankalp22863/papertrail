// Pure helpers for the topic mind map (no DOM), shared by the page and tests.

/** The six topic colors, in the sidebar's order (topic i gets COLORS[i % 6]). */
export const COLORS = ['purple', 'blue', 'orange', 'green', 'pink', 'teal'];

const clean = t => String(t || '').trim();
/** A paper's topics, each once whatever its capitals: [{key, name}]. */
function topicsOf(paper) {
  const seen = new Map();
  for (const g of paper.groups || []) { const name = clean(g), key = name.toLowerCase(); if (key && !seen.has(key)) seen.set(key, name); }
  return [...seen.entries()].map(([key, name]) => ({key, name}));
}

/**
 * Topics as circles and the links between them: two topics are linked when at least one paper
 * has both (weight = how many). With `withPapers`, each paper is also a small node linked to its topics.
 * Topics are matched case-insensitively and keep the sidebar's alphabetical order (for colors).
 */
export function topicGraph(papers = [], {withPapers = false} = {}) {
  const topics = new Map();
  for (const p of papers) for (const {key, name} of topicsOf(p)) {
    const t = topics.get(key) || {id: `t:${key}`, kind: 'topic', name, papers: 0, read: 0};
    t.papers += 1;
    if (p.status === 'Read') t.read += 1;
    topics.set(key, t);
  }
  const nodes = [...topics.values()].sort((a, b) => a.name.localeCompare(b.name)).map((t, i) => ({...t, color: COLORS[i % COLORS.length]}));
  const pairs = new Map();
  for (const p of papers) {
    const keys = topicsOf(p).map(t => t.key).sort();
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const id = `t:${keys[i]}|t:${keys[j]}`;
      pairs.set(id, (pairs.get(id) || 0) + 1);
    }
  }
  const links = [...pairs.entries()].map(([id, weight]) => { const [source, target] = id.split('|'); return {id, source, target, weight, kind: 'topic'}; });
  if (withPapers) {
    const colorOf = new Map(nodes.map(n => [n.id, n.color]));
    for (const p of papers) {
      const keys = topicsOf(p).map(t => t.key);
      if (!keys.length) continue;
      const id = `p:${p.id}`;
      nodes.push({id, kind: 'paper', name: p.title || 'Untitled paper', status: p.status, paper: p, color: colorOf.get(`t:${keys[0]}`)});
      for (const k of keys) links.push({id: `${id}|t:${k}`, source: id, target: `t:${k}`, weight: 1, kind: 'paper'});
    }
  }
  return {nodes, links};
}

/** Circle size: grows with the square root of the paper count, so big topics don't swamp the map. */
export const radius = node => node.kind === 'paper' ? 6 : Math.round(22 + Math.sqrt(node.papers || 1) * 9);

/** Topics linked to this one (by shared papers), heaviest first. */
export function neighbors(graph, id) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  return graph.links.filter(l => l.kind === 'topic' && (l.source === id || l.target === id))
    .sort((a, b) => b.weight - a.weight)
    .map(l => ({node: byId.get(l.source === id ? l.target : l.source), weight: l.weight}));
}

/** Starting positions on a loose spiral around the center (deterministic, so the map opens the same way). */
export function place(nodes, width, height, previous = new Map()) {
  return nodes.map((n, i) => {
    const old = previous.get(n.id);
    if (old) return {...n, x: old.x, y: old.y, vx: old.vx, vy: old.vy};
    const angle = i * 2.399963, dist = 30 + 26 * Math.sqrt(i); // golden angle
    return {...n, x: width / 2 + Math.cos(angle) * dist, y: height / 2 + Math.sin(angle) * dist, vx: 0, vy: 0, phase: i * 1.7};
  });
}

/**
 * One physics step, in place: circles push each other apart, links pull like springs, a soft pull
 * keeps everything near the center, and (unless `jiggle` is 0) each circle wanders a little, so the
 * map never quite sits still. Nodes with `fixed` set (being dragged) don't move.
 */
export function step(nodes, links, {width, height, time = 0, jiggle = 1}) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const cx = width / 2, cy = height / 2;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i], ra = radius(a);
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j], rb = radius(b);
      let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 < 0.01) { dx = 0.1 * (i - j || 1); dy = 0.1; d2 = dx * dx + dy * dy; }
      const d = Math.sqrt(d2);
      const papers = a.kind === 'paper' || b.kind === 'paper';
      let f = (papers ? 300 : 16000) / d2;
      const gap = ra + rb + (papers ? 6 : 70); // room for the labels under topic circles
      if (d < gap) f += (gap - d) * 0.25; // don't overlap
      const fx = dx / d * f, fy = dy / d * f;
      a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
    }
  }
  for (const l of links) {
    const a = byId.get(l.source), b = byId.get(l.target);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(1, Math.hypot(dx, dy));
    const rest = l.kind === 'paper' ? radius(b) + 26 : radius(a) + radius(b) + 90;
    const k = l.kind === 'paper' ? 0.05 : 0.02 * Math.min(3, l.weight);
    const f = (d - rest) * k, fx = dx / d * f, fy = dy / d * f;
    a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
  }
  for (const n of nodes) {
    if (n.fixed) { n.vx = 0; n.vy = 0; continue; }
    const pull = n.kind === 'paper' ? 0.002 : 0.0035;
    n.vx += (cx - n.x) * pull * (height / Math.max(width, 1));
    n.vy += (cy - n.y) * pull;
    if (jiggle) {
      const p = n.phase || 0;
      n.vx += Math.sin(time * 0.0011 + p) * 0.06 * jiggle;
      n.vy += Math.cos(time * 0.0013 + p * 1.3) * 0.06 * jiggle;
    }
    n.vx *= 0.86; n.vy *= 0.86;
    const speed = Math.hypot(n.vx, n.vy);
    if (speed > 12) { n.vx *= 12 / speed; n.vy *= 12 / speed; }
    n.x += n.vx; n.y += n.vy;
    const r = radius(n);
    n.x = Math.min(width - r, Math.max(r, n.x));
    n.y = Math.min(height - r, Math.max(r, n.y));
  }
}

/** A random kick for every circle ("Shake it"). `random` is injectable for tests. */
export function shake(nodes, strength = 9, random = Math.random) {
  for (const n of nodes) if (!n.fixed) { n.vx += (random() - 0.5) * 2 * strength; n.vy += (random() - 0.5) * 2 * strength; }
}
