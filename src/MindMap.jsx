import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Network, Shuffle, Pause, Play, ArrowUpRight, Circle} from 'lucide-react';
import {topicGraph, radius, neighbors, place, step, shake} from './mindmap-core';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Topics as circles that drift and jiggle, linked when papers share them. Drag a circle to move it,
 * hover to see its neighbors, click to open the topic in the library.
 */
export function MindMap({papers, onTopic, onOpenPaper}) {
  const [showPapers, setShowPapers] = useState(false);
  const [paused, setPaused] = useState(reducedMotion);
  const [focus, setFocus] = useState(null);
  const [size, setSize] = useState({width: 900, height: 560});
  const graph = useMemo(() => topicGraph(papers, {withPapers: showPapers}), [papers, showPapers]);
  const topicsOnly = useMemo(() => showPapers ? topicGraph(papers) : graph, [papers, showPapers, graph]);
  const wrap = useRef(null), svg = useRef(null);
  const sim = useRef([]), els = useRef(new Map()), lines = useRef(new Map());
  const drag = useRef(null), pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Fit the drawing to its box.
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(([e]) => {
      const width = Math.max(320, Math.round(e.contentRect.width));
      setSize({width, height: width < 640 ? 460 : 580});
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // New graph: keep circles that were already on screen where they were.
  useEffect(() => {
    const previous = new Map(sim.current.map(n => [n.id, n]));
    sim.current = place(graph.nodes, size.width, size.height, previous);
  }, [graph, size.width, size.height]);

  // The animation loop: physics, then move the SVG elements directly (no React re-render per frame).
  useEffect(() => {
    let frame, settle = 240;
    const tick = time => {
      const still = pausedRef.current;
      if (!still || settle > 0 || drag.current) {
        step(sim.current, graph.links, {width: size.width, height: size.height, time, jiggle: still ? 0 : 1});
        if (still && !drag.current) settle -= 1;
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    const draw = () => {
      const at = new Map(sim.current.map(n => [n.id, n]));
      for (const n of sim.current) els.current.get(n.id)?.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
      for (const l of graph.links) {
        const a = at.get(l.source), b = at.get(l.target), line = lines.current.get(l.id);
        if (!a || !b || !line) continue;
        line.setAttribute('x1', a.x.toFixed(1)); line.setAttribute('y1', a.y.toFixed(1));
        line.setAttribute('x2', b.x.toFixed(1)); line.setAttribute('y2', b.y.toFixed(1));
      }
    };
    draw();
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [graph, size.width, size.height, paused]);

  const point = e => { const r = svg.current.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  function down(e, node) {
    const n = sim.current.find(x => x.id === node.id);
    if (!n) return;
    e.preventDefault();
    svg.current.setPointerCapture?.(e.pointerId);
    const p = point(e);
    drag.current = {node: n, dx: n.x - p.x, dy: n.y - p.y, start: p, moved: false, data: node};
    n.fixed = true;
  }
  function move(e) {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 4) d.moved = true;
    d.node.x = p.x + d.dx; d.node.y = p.y + d.dy;
  }
  function up() {
    const d = drag.current;
    if (!d) return;
    d.node.fixed = false;
    drag.current = null;
    if (!d.moved) open(d.data);
  }
  const open = node => node.kind === 'paper' ? onOpenPaper?.(node.paper) : onTopic?.(node.name);

  const topics = topicsOnly.nodes;
  if (!topics.length) return <div className="empty"><Network size={32}/><h3>No topics yet</h3><p>Tag papers with topics and they show up here as circles, linked when papers share them.</p></div>;

  const focused = focus && graph.nodes.find(n => n.id === focus);
  const near = focused?.kind === 'topic' ? neighbors(topicsOnly, focused.id) : [];
  const lit = focused ? new Set([focused.id, ...near.map(x => x.node.id), ...graph.links.filter(l => l.source === focused.id || l.target === focused.id).map(l => l.source === focused.id ? l.target : l.source)]) : null;
  const maxWeight = Math.max(1, ...graph.links.map(l => l.weight));
  const busiest = [...topics].sort((a, b) => b.papers - a.papers)[0];
  const lonely = topics.filter(t => !topicsOnly.links.some(l => l.source === t.id || l.target === t.id));

  return <section className="mindmap">
    <div className="mindmap-bar">
      <span className="muted small">{topics.length} {topics.length === 1 ? 'topic' : 'topics'} · {topicsOnly.links.length} {topicsOnly.links.length === 1 ? 'link' : 'links'} · biggest: <b>{busiest.name}</b></span>
      <div className="mindmap-actions">
        <label className="mindmap-check"><input type="checkbox" checked={showPapers} onChange={e => setShowPapers(e.target.checked)}/>Show papers</label>
        <button onClick={() => { if (paused) setPaused(false); shake(sim.current); }}><Shuffle size={14}/>Shake it</button>
        <button aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? <><Play size={14}/>Jiggle</> : <><Pause size={14}/>Hold still</>}</button>
      </div>
    </div>
    <div className="mindmap-canvas" ref={wrap}>
      <svg ref={svg} width={size.width} height={size.height} viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label="Mind map of your topics"
        onPointerMove={move} onPointerUp={up} onPointerCancel={up} className={focused ? 'has-focus' : ''}>
        <defs><pattern id="mm-dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="mm-grid-dot"/></pattern></defs>
        <rect width="100%" height="100%" fill="url(#mm-dots)"/>
        <g>{graph.links.map(l => <line key={l.id} ref={el => el ? lines.current.set(l.id, el) : lines.current.delete(l.id)}
          className={`mm-link ${l.kind}${lit && lit.has(l.source) && lit.has(l.target) && (l.source === focus || l.target === focus) ? ' lit' : ''}`}
          strokeWidth={l.kind === 'paper' ? 1 : 1.5 + 4 * l.weight / maxWeight}/>)}</g>
        <g>{graph.nodes.map(n => {
          const r = radius(n);
          return <g key={n.id} ref={el => el ? els.current.set(n.id, el) : els.current.delete(n.id)}
            className={`mm-node ${n.kind} ${n.color || ''}${n.kind === 'paper' ? ` ${String(n.status).replace(' ', '-').toLowerCase()}` : ''}${lit ? (lit.has(n.id) ? ' lit' : ' dim') : ''}`}
            role="button" tabIndex={0} aria-label={n.kind === 'topic' ? `${n.name}: ${n.papers} ${n.papers === 1 ? 'paper' : 'papers'}, ${n.read} read. Open in library` : `${n.name} (${n.status}). Open notes`}
            onPointerDown={e => down(e, n)} onPointerEnter={() => setFocus(n.id)} onPointerLeave={() => setFocus(f => f === n.id ? null : f)}
            onFocus={() => setFocus(n.id)} onBlur={() => setFocus(f => f === n.id ? null : f)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n); } }}>
            <title>{n.kind === 'topic' ? `${n.name} · ${n.papers} papers` : n.name}</title>
            {n.kind === 'topic' ? <>
              <circle className="mm-halo" r={r + 7}/>
              <circle className="mm-ring" r={r}/>
              {n.read > 0 && <circle className="mm-progress" r={r - 4} pathLength="100" strokeDasharray={`${Math.round(n.read / n.papers * 100)} 100`} transform="rotate(-90)"/>}
              <text className="mm-count" dy="0.35em">{n.papers}</text>
              <text className="mm-label" y={r + 16}>{n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}</text>
            </> : <circle className="mm-dot" r={r}/>}
          </g>;
        })}</g>
      </svg>
      {focused && <div className="mindmap-card" aria-live="polite">
        {focused.kind === 'topic' ? <>
          <strong className={focused.color}><Circle size={10}/>{focused.name}</strong>
          <span>{focused.papers} {focused.papers === 1 ? 'paper' : 'papers'} · {focused.read} read</span>
          <span className="muted small">{near.length ? `Linked to ${near.slice(0, 4).map(x => `${x.node.name} (${x.weight})`).join(', ')}${near.length > 4 ? ` and ${near.length - 4} more` : ''}` : 'No shared papers with other topics yet.'}</span>
          <span className="muted small">Click to open in the library · drag to move</span>
        </> : <>
          <strong>{focused.name}</strong>
          <span className="muted small">{focused.status} · click to open notes</span>
        </>}
      </div>}
    </div>
    <div className="mindmap-legend">
      <span><i className="mm-key ring"/>circle size = papers</span>
      <span><i className="mm-key arc"/>inner arc = share read</span>
      <span><i className="mm-key line"/>line = papers in both topics</span>
      {lonely.length > 0 && <span className="muted">islands: {lonely.slice(0, 3).map(t => t.name).join(', ')}{lonely.length > 3 ? '…' : ''}</span>}
      <button className="text-button" onClick={() => onTopic?.(busiest.name)}>Open {busiest.name} <ArrowUpRight size={13}/></button>
    </div>
  </section>;
}
