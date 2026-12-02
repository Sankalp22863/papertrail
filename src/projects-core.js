// Pure helpers for research projects (no network): templates, workflow, snapshots, links.
// Private projects live in the library document, next to papers and goals. Shared projects live in
// Supabase (shared_projects) and refer to papers by bibliographic reference, since members' libraries differ.
import {paperKeys} from './ratings-core.js';

const t = (name, tasks) => ({name, tasks});
/** Starting points for a project's workflow. Every stage and task stays editable. */
export const PROJECT_TEMPLATES = [
  {id: 'research-paper', name: 'Research paper', blurb: 'From idea to submission.', stages: [
    t('Idea', ['Write the one-sentence question', 'List what success looks like']),
    t('Literature review', ['Collect 10 related papers', 'Summarize the closest 3 prior works']),
    t('Experiments', ['Set up the baseline', 'Run the main experiment', 'Run ablations']),
    t('Analysis', ['Make the key figures', 'Check results against the question']),
    t('Writing', ['Outline the paper', 'Draft every section', 'Get feedback from a colleague']),
    t('Submission', ['Format for the venue', 'Submit and archive the version']),
  ]},
  {id: 'course-project', name: 'Course project', blurb: 'Proposal, build, evaluate, present.', stages: [
    t('Proposal', ['Pick the topic', 'Write the proposal']),
    t('Background', ['Read the key papers', 'Choose tools and datasets']),
    t('Implementation', ['Build a working prototype', 'Track what changed each week']),
    t('Evaluation', ['Measure against a baseline', 'Collect figures and tables']),
    t('Report & presentation', ['Write the report', 'Prepare the slides', 'Rehearse the talk']),
  ]},
  {id: 'literature-survey', name: 'Literature survey', blurb: 'Scope, read, synthesize, write.', stages: [
    t('Scope', ['Define the survey question', 'Set inclusion criteria']),
    t('Collect', ['Search venues and arXiv', 'Shortlist papers']),
    t('Read & annotate', ['Read and tag each paper', 'Note methods and results']),
    t('Synthesize', ['Group papers into themes', 'Build a comparison table']),
    t('Write-up', ['Draft the survey', 'Share for review']),
  ]},
  {id: 'blank', name: 'Blank', blurb: 'Three simple stages to rename.', stages: [
    t('Plan', []), t('Do', []), t('Wrap up', []),
  ]},
];

/** The template every snapshot starts from. */
export const SNAPSHOT_SECTIONS = [
  ['summary', 'Summary', 'Where the project stands, in a sentence or two.'],
  ['progress', 'Progress since last snapshot', 'What got done.'],
  ['results', 'Results & figures', 'Numbers, plots, or findings worth remembering.'],
  ['blockers', 'Blockers & risks', 'What is in the way.'],
  ['next', 'Next steps', 'What happens before the next snapshot.'],
];

const uid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function newProject({title, description = '', templateId = 'research-paper', now = new Date().toISOString()}) {
  const template = PROJECT_TEMPLATES.find(x => x.id === templateId) || PROJECT_TEMPLATES[0];
  const stages = template.stages.map(s => ({id: uid(), name: s.name, tasks: s.tasks.map(text => ({id: uid(), text, done: false}))}));
  return {id: uid(), title: String(title).trim(), description: String(description).trim(), template: template.id,
    stages, currentStage: stages[0]?.id || null, links: [], paperIds: [], snapshots: [], createdAt: now, updatedAt: now};
}

/** Task counts overall and per stage. */
export function projectProgress(project) {
  const tasks = (project.stages || []).flatMap(s => s.tasks || []);
  const done = tasks.filter(x => x.done).length;
  const index = Math.max(0, (project.stages || []).findIndex(s => s.id === project.currentStage));
  return {done, total: tasks.length, pct: tasks.length ? Math.round(done / tasks.length * 100) : 0,
    stageIndex: index, stageCount: (project.stages || []).length, stage: project.stages?.[index]?.name || ''};
}

/** Papers the project links to that still exist in the library. */
export const projectPapers = (project, papers) => {
  const byId = new Map(papers.map(p => [p.id, p]));
  return (project.paperIds || []).map(id => byId.get(id)).filter(Boolean);
};
/** Projects that include this library paper: by id (private projects) or by DOI/arXiv/title match (shared ones). */
export function projectsForPaper(paper, projects) {
  const keys = new Set(paperKeys(paper));
  return projects.filter(p => (p.paperIds || []).includes(paper.id) || (p.paperRefs || []).some(r => (r.keys || []).some(k => keys.has(k))) || (p.shareKeys || []).some(k => keys.has(k)));
}
/** What a shared project stores about a paper, so every member can see it. */
export function paperRef(paper) {
  const pick = k => String(paper?.[k] || '').trim().slice(0, k === 'title' ? 300 : 200);
  return {keys: paperKeys(paper).slice(0, 3), title: pick('title'), authors: pick('authors'), year: pick('year'), venue: pick('venue'), url: pick('url')};
}
/** The library paper matching a reference, if this reader has it. */
export function findInLibrary(ref, papers) {
  const keys = new Set(ref?.keys || []);
  return keys.size ? papers.find(p => paperKeys(p).some(k => keys.has(k))) || null : null;
}
/**
 * The project's papers as {ref, paper}: private projects list library papers by id;
 * shared projects list references, matched to this reader's copy when they have one.
 */
export function projectPaperEntries(project, papers) {
  if (Array.isArray(project.paperRefs)) return project.paperRefs.map(ref => ({ref, paper: findInLibrary(ref, papers)}));
  return projectPapers(project, papers).map(paper => ({ref: paperRef(paper), paper}));
}
/** New references after picking papers from my library; papers only other members have are kept. */
export function mergePaperRefs(refs, papers, pickedIds) {
  const picked = papers.filter(p => pickedIds.includes(p.id));
  const kept = refs.filter(ref => !findInLibrary(ref, papers));
  return [...kept, ...picked.map(paperRef)];
}
/** A private project as shared-project data: references instead of library ids, no local-only fields. */
export function toSharedData(project, papers) {
  const {id, shared, paperIds, ...rest} = project;
  return {...rest, paperRefs: projectPaperEntries(project, papers).map(e => e.ref)};
}
/** The stored document for a shared project (its id and membership live in their own columns). */
export function sharedData(project) {
  const {id, shared, ...rest} = project;
  return rest;
}

/**
 * A dated record of the project. Stage, tasks, and paper counts are copied by value,
 * so later edits to the project never rewrite earlier snapshots.
 */
export function captureSnapshot(project, papers, {title = '', sections = {}, links = []} = {}, now = new Date().toISOString(), entries = null) {
  const progress = projectProgress(project);
  const linked = entries || projectPaperEntries(project, papers);
  return {
    id: uid(), at: now, title: String(title).trim(),
    sections: Object.fromEntries(SNAPSHOT_SECTIONS.map(([key]) => [key, String(sections[key] || '').trim()])),
    links: cleanLinks(links),
    state: {stage: progress.stage, stageIndex: progress.stageIndex, stageCount: progress.stageCount,
      done: progress.done, total: progress.total, pct: progress.pct,
      papers: linked.length, papersRead: linked.filter(e => e.paper?.status === 'Read').length,
      stages: (project.stages || []).map(s => ({name: s.name, done: s.tasks.filter(x => x.done).length, total: s.tasks.length}))},
  };
}

/** What a link points at, for its icon and label. */
export function linkKind(url) {
  let host = '', path = '';
  try { const u = new URL(url); host = u.hostname.toLowerCase(); path = u.pathname; } catch { return 'link'; }
  if (host === 'docs.google.com') {
    if (path.startsWith('/presentation/')) return 'slides';
    if (path.startsWith('/document/')) return 'doc';
    if (path.startsWith('/spreadsheets/')) return 'sheet';
    return 'drive';
  }
  if (host === 'drive.google.com') return 'drive';
  if (host === 'www.overleaf.com' || host === 'overleaf.com') return 'overleaf';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (host === 'colab.research.google.com') return 'colab';
  if (host === 'arxiv.org' || host === 'doi.org') return 'paper';
  return 'link';
}
export const LINK_LABELS = {slides: 'Google Slides', doc: 'Google Doc', sheet: 'Google Sheet', drive: 'Google Drive', overleaf: 'Overleaf', github: 'GitHub', colab: 'Colab', paper: 'Paper', link: 'Link'};

/** Only http(s) links are kept; each gets a kind and a label. */
export function cleanLinks(links = []) {
  const out = [];
  for (const link of links) {
    let url;
    try { url = new URL(String(link?.url || '').trim()); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    const kind = linkKind(url.href);
    out.push({url: url.href, kind, label: String(link.label || '').trim().slice(0, 80) || LINK_LABELS[kind]});
  }
  return out.slice(0, 12);
}

/**
 * The embeddable address of a Google Slides deck, built from its id only (never the typed URL).
 * The deck shows only if it is shared or published; private decks ask the viewer to sign in.
 */
export function slidesEmbedUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname !== 'docs.google.com') return '';
    const m = u.pathname.match(/^\/presentation\/d\/(e\/)?([A-Za-z0-9_-]{10,})/);
    if (!m) return '';
    return m[1] ? `https://docs.google.com/presentation/d/e/${m[2]}/embed` : `https://docs.google.com/presentation/d/${m[2]}/embed`;
  } catch { return ''; }
}

const fold = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/** Search a library paper: every word typed must appear somewhere (partial words count, any order). */
export function paperMatches(paper, query) {
  const words = fold(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([paper.title, paper.authors, paper.venue, paper.year, paper.status, ...(paper.groups || [])].join(' ')).replace(/[^a-z0-9]+/g, ' ');
  return words.every(w => hay.includes(w));
}
