// Pure helpers for friends and reading groups (no network), shared by the app and tests.
import {paperKeys, cleanRatings} from './ratings-core.js';

/** The most people who can share one paper in one group (also enforced in supabase/groups.sql). */
export const MAX_SHARERS = 10;

// The summary fields always shared. Personal notes, the annotated PDF, and star ratings are shared
// when ticked (all are by default).
const LIMITS = {title: 300, authors: 500, year: 10, venue: 120, url: 500, status: 20, takeaway: 1000, methods: 1500, findings: 1500, limitations: 1500, nextSteps: 1500, abstract: 2500};
export const SHARED_FIELDS = Object.keys(LIMITS);

/** Share everything unless the sharer unticks something. */
export const SHARE_ALL = Object.freeze({notes: true, pdf: true, ratings: true});
/** A PDF a group can open: only cloud uploads (local-browser PDFs can't be shared). */
export const sharablePdf = paper => paper?.file && !paper.file.local && paper.file.id ? paper.file : null;
/** What the sharer chose for a stored share. Choices that didn't exist yet when it was shared default to on. */
export function includeOf(snapshot) {
  const inc = snapshot?.include;
  if (!inc) return {...SHARE_ALL};
  return {notes: !!inc.notes, pdf: !!inc.pdf, ratings: inc.ratings === undefined ? true : !!inc.ratings};
}
/** What a group sees of a library paper. */
export function shareSnapshot(paper = {}, include = SHARE_ALL) {
  const out = {};
  for (const [key, max] of Object.entries(LIMITS)) out[key] = String(paper[key] ?? '').trim().slice(0, max);
  out.topics = (paper.groups || []).map(g => String(g).trim().slice(0, 60)).filter(Boolean).slice(0, 12);
  out.include = {notes: !!include.notes, pdf: !!include.pdf, ratings: !!include.ratings};
  if (include.ratings) out.ratings = cleanRatings(paper.ratings, paper.groups || []);
  if (include.notes) out.notes = String(paper.notes ?? '').trim().slice(0, 8000);
  const pdf = include.pdf && sharablePdf(paper);
  if (pdf) out.pdf = {path: String(pdf.id), name: String(pdf.name || 'annotated.pdf').slice(0, 200)};
  return out;
}
/** Identifiers used to recognize the same paper across people's libraries. */
export const shareKeys = paper => paperKeys(paper).slice(0, 3);

/** Whether a stored snapshot still matches the library paper with the sharer's choices (key order is ignored). */
export function sameSnapshot(stored = {}, paper) {
  const fresh = shareSnapshot(paper, includeOf(stored));
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return [...SHARED_FIELDS, 'notes'].every(k => (stored?.[k] ?? '') === (fresh[k] ?? '')) && same(stored?.topics || [], fresh.topics)
    && same(stored?.include, fresh.include) && same(stored?.pdf && {path: stored.pdf.path, name: stored.pdf.name}, fresh.pdf)
    && same(sortedEntries(stored?.ratings), sortedEntries(fresh.ratings));
}
const sortedEntries = obj => obj ? Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)) : null;
/**
 * The group's view of a paper's relevance: per topic, the average of every shared rating
 * (topics match case-insensitively). Highest first.
 */
export function groupRatings(versions) {
  const topics = new Map();
  for (const v of versions) for (const [topic, stars] of Object.entries(v.paper?.ratings || {})) {
    const n = Number(stars);
    if (!(n >= 1 && n <= 5)) continue;
    const key = topic.trim().toLowerCase(), t = topics.get(key) || {category: topic.trim(), sum: 0, count: 0};
    t.sum += n; t.count += 1; topics.set(key, t);
  }
  return [...topics.values()].map(t => ({category: t.category, avg: Math.round(t.sum / t.count * 10) / 10, count: t.count}))
    .sort((a, b) => b.avg - a.avg || b.count - a.count || a.category.localeCompare(b.category));
}
/** Which of my shares to refresh or remove after the library changed. */
export function shareChanges(rows, papers) {
  const byId = new Map(papers.map(p => [String(p.id), p]));
  const remove = [], update = [];
  for (const row of rows) {
    const paper = byId.get(row.paper_id);
    if (!paper || !shareKeys(paper).length) remove.push(row);
    else if (!sameSnapshot(row.paper, paper) || JSON.stringify([...row.paper_keys].sort()) !== JSON.stringify([...shareKeys(paper)].sort())) update.push({row, paper, include: includeOf(row.paper)});
  }
  return {remove, update};
}
/** One tile per shared paper, newest activity first; each tile lists up to 10 versions, mine first. */
export function buildTiles(rows, me) {
  const tiles = new Map();
  for (const row of rows) (tiles.get(row.tile_id) || tiles.set(row.tile_id, []).get(row.tile_id)).push(row);
  return [...tiles.entries()].map(([id, versions]) => {
    versions.sort((a, b) => (b.user_id === me) - (a.user_id === me) || String(a.shared_at).localeCompare(String(b.shared_at)));
    const latest = versions.reduce((m, v) => String(v.shared_at) > m ? String(v.shared_at) : m, '');
    return {id, versions: versions.slice(0, MAX_SHARERS), latest};
  }).sort((a, b) => b.latest.localeCompare(a.latest));
}
/** Whether a library already holds a paper matching any of these keys. */
export function inLibrary(keys, papers) {
  const wanted = new Set(keys);
  return papers.some(p => paperKeys(p).some(k => wanted.has(k)));
}
/** Friends, incoming requests, and sent requests, from the viewer's side. */
export function friendLists(friendships, me) {
  const out = {friends: [], incoming: [], outgoing: []};
  for (const f of friendships) {
    const other = f.requester === me ? f.addressee : f.requester;
    if (f.status === 'accepted') out.friends.push(other);
    else (f.requester === me ? out.outgoing : out.incoming).push(other);
  }
  return out;
}
/** What I may do to another member of a group (the database enforces the same rules). */
export function memberActions({me, ownerId, roles, target}) {
  const none = {remove: false, promote: false, demote: false};
  if (target === me || target === ownerId || roles[me] !== 'admin') return none;
  const owner = me === ownerId, theirs = roles[target];
  return {remove: owner || theirs === 'member', promote: theirs === 'member', demote: owner && theirs === 'admin'};
}
/** owner, admin, or member, for labels. */
export const roleLabel = (id, ownerId, roles) => id === ownerId ? 'owner' : roles[id] === 'admin' ? 'admin' : 'member';
export function displayName(profile) {
  if (!profile) return 'Unknown reader';
  return profile.display_name?.trim() || profile.handle || profile.email?.split('@')[0] || 'Reader';
}
/** A user ID as typed (spaces, a leading @, and capitals ignored). */
export const cleanHandle = text => String(text || '').trim().replace(/^@+/, '').toLowerCase();
/** Why a user ID can't be used, or '' when it is fine (the database checks it again). */
export function handleProblem(text) {
  return /^[a-z0-9_]{3,20}$/.test(cleanHandle(text)) ? '' : 'User IDs are 3-20 characters: lowercase letters, numbers, and underscores.';
}
export function initials(profile) {
  const words = displayName(profile).split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] || '?') + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase();
}
const AVATAR_COLORS = ['purple', 'blue', 'orange', 'green', 'pink', 'teal'];
export function avatarColor(id = '') {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
/** Only https photo URLs are shown. */
export function avatarUrl(profile) {
  try { const url = new URL(profile?.avatar_url || ''); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
}

/** Above this many shared papers, a group shows one deck per person instead of every tile. */
export const DECK_THRESHOLD = 10;
/** Above this many shared papers, a group always shows decks by person. */
export const DECKS_ONLY_THRESHOLD = 25;
/**
 * Which view a group opens on: always by person above 25 papers; otherwise the reader's default
 * ('auto' = all papers up to 10, by person above), unless they switched views just now.
 */
export function groupView(count, preference = 'auto', choice = null) {
  if (count > DECKS_ONLY_THRESHOLD) return 'people';
  if (choice) return choice;
  if (preference === 'all' || preference === 'people') return preference;
  return count > DECK_THRESHOLD ? 'people' : 'all';
}
/** One deck per person: every paper they shared (a paper shared by several people is in each deck), newest first. */
export function decksByPerson(tiles) {
  const decks = new Map();
  for (const t of tiles) for (const v of t.versions) {
    const d = decks.get(v.user_id) || {user_id: v.user_id, tiles: [], latest: ''};
    d.tiles.push({tile: t, version: v});
    if (String(v.shared_at) > d.latest) d.latest = String(v.shared_at);
    decks.set(v.user_id, d);
  }
  return [...decks.values()].map(d => ({...d, tiles: d.tiles.sort((a, b) => String(b.version.shared_at).localeCompare(String(a.version.shared_at)))}))
    .sort((a, b) => b.tiles.length - a.tiles.length || b.latest.localeCompare(a.latest));
}
/** A shared version as something the library search understands. */
export const versionSearchable = v => ({title: v.paper?.title, authors: v.paper?.authors, venue: v.paper?.venue, year: v.paper?.year, status: v.paper?.status, groups: v.paper?.topics || []});

// ===== Friend profiles =====
const DAY = 86400000;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** A date-only value (2026-11-20) as that day in local time; full timestamps as they are. */
export const localDate = value => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(value);
};
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** How long two people have been friends, e.g. "today", "5 days", "3 months", "1 year, 2 months". */
export function friendshipAge(since, now = new Date()) {
  const start = new Date(since);
  if (!since || Number.isNaN(start.getTime())) return '';
  const days = Math.max(0, Math.floor((now - start) / DAY));
  if (days < 1) return 'today';
  if (days < 31) return plural(days, 'day');
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth() - (now.getDate() < start.getDate() ? 1 : 0);
  months = Math.max(1, months);
  if (months < 12) return plural(months, 'month');
  const years = Math.floor(months / 12), rest = months % 12;
  return rest ? `${plural(years, 'year')}, ${plural(rest, 'month')}` : plural(years, 'year');
}
/** A playful rank from the number of papers read. */
export function readerTitle(read = 0) {
  const ranks = [[100, 'Walking survey paper'], [40, 'Literature-review machine'], [15, 'Footnote fanatic'], [5, 'Citation collector'], [1, 'Abstract skimmer'], [0, 'Fresh tab, no papers']];
  return ranks.find(([min]) => read >= min)[1];
}
/** Months in a row, ending this month (or last month, if nothing is read yet this month), with a paper read. */
export function readingStreak(readMonths = {}, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), 1);
  if (!readMonths[monthKey(d)]) d.setMonth(d.getMonth() - 1);
  let n = 0;
  while (readMonths[monthKey(d)] > 0) { n += 1; d.setMonth(d.getMonth() - 1); }
  return n;
}
/** Their top topics that also appear in my library (case-insensitive), in their order. */
export function topicsInCommon(topics = [], myPapers = []) {
  const mine = new Set(myPapers.flatMap(p => p.groups || []).map(g => String(g).trim().toLowerCase()));
  return topics.filter(t => mine.has(String(t.name).trim().toLowerCase())).map(t => t.name);
}
/**
 * Light-hearted one-liners about a friend's reading, most specific first. Deterministic, so the
 * same stats always give the same lines; the profile shows one at a time.
 */
export function funFacts(stats = {}, {now = new Date(), common = null, name = 'They'} = {}) {
  const {papers = 0, read = 0, reading = 0, to_read: toRead = 0, with_pdf: withPdf = 0, with_takeaway: withTakeaway = 0, topics = [], last_read: lastRead} = stats;
  if (!papers) return [`${name}'s library is emptier than a reviewer's list of compliments.`];
  const out = [], streak = readingStreak(stats.read_months, now), thisMonth = stats.read_months?.[monthKey(now)] || 0;
  if (thisMonth >= 4) out.push(`Already ${thisMonth} papers read this month. Somebody's showing off.`);
  if (streak >= 3) out.push(`${streak}-month reading streak. Do not break the chain.`);
  if (toRead >= 5 && toRead >= read * 2) out.push(`To-read pile: ${toRead}. Read pile: ${read}. Optimism is a renewable resource.`);
  if (reading >= 3) out.push(`Reading ${reading} papers at once. Tab count: probably alarming.`);
  const days = lastRead ? Math.floor((now - localDate(lastRead)) / DAY) : null;
  if (days !== null && days >= 60) out.push(`Last finished a paper ${days} days ago. A gentle nudge may be in order.`);
  const top = topics[0];
  if (top && papers >= 4 && top.papers / papers >= 0.5) out.push(`${Math.round(top.papers / papers * 100)}% of the library is ${top.name}. Specialist energy.`);
  if (read >= 3 && withTakeaway / read < 0.3) out.push('Reads the papers, skips the takeaways. Living dangerously.');
  if (withPdf >= 5) out.push(`${withPdf} annotated PDFs. Highlighter budget: concerning.`);
  if (common && common.length === 0 && topics.length) out.push('Zero topics in common with you. Opposites attract?');
  if (common && common.length >= 3) out.push(`${common.length} topics in common with you. Basically a reading-group-in-waiting.`);
  if (read) out.push(`${read} ${read === 1 ? 'paper' : 'papers'} read: about ${(read * 12).toLocaleString('en-US')} pages and ${read * 2} cups of coffee, give or take.`);
  else out.push(`${plural(papers, 'paper')} saved, none finished yet. The collector phase is valid.`);
  return out;
}
