import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FolderKanban, Plus, Trash2, Pencil, Camera, Presentation, FileText, Sheet, HardDrive, Github, FileCode, NotebookPen, BookOpen, Link as LinkIcon, Eye, EyeOff, X, Check, ArrowUpRight, ChevronUp, ChevronDown, History, Users, UserPlus, Share2, Lock, Crown, LogOut, Mail, Settings, Clock, Search, MoreHorizontal} from 'lucide-react';
import {Modal, Points, RenameField} from './ui';
import {safeUrl, shortAuthors} from './research';
import {paperMatches, PROJECT_TEMPLATES, SNAPSHOT_SECTIONS, newProject, projectProgress, projectPaperEntries, findInLibrary, mergePaperRefs, toSharedData, sharedData, captureSnapshot, cleanLinks, slidesEmbedUrl, LINK_LABELS} from './projects-core';
import {cloud} from './storage';
import {loadSocial, removeProjectTile, loadProjectShares, shareToProject, unshareFromProject, loadSharedProjects, loadSharedProject, createSharedProject, saveSharedProject, deleteSharedProject, addProjectMember, removeProjectMember, GROUPS_SETUP} from './social';
import {friendLists, displayName, buildTiles, SHARE_ALL, MAX_SHARERS} from './social-core';
import {Avatar, FriendPicker, InviteDialog, PaperVersionsModal, ShareOptions} from './Groups';
import {MeetingSummary, MeetingEditor} from './Meeting';
import {nextMeeting, describeMeeting} from './meeting-core';

const ICONS = {slides: Presentation, doc: FileText, sheet: Sheet, drive: HardDrive, overleaf: FileCode, github: Github, colab: NotebookPen, paper: BookOpen, link: LinkIcon};
const day = iso => iso ? new Date(iso).toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'}) : '';
const uid = () => crypto.randomUUID();

/** One link chip; Google Slides decks can be previewed inline. */
function LinkChip({link, onRemove, busy}) {
  const [open, setOpen] = useState(false);
  const href = safeUrl(link.url), Icon = ICONS[link.kind] || LinkIcon, embed = link.kind === 'slides' ? slidesEmbedUrl(link.url) : '';
  if (!href) return null;
  return <li className={`link-chip ${link.kind}`}>
    <div className="link-row"><a href={href} target="_blank" rel="noreferrer"><Icon size={15}/><span>{link.label}</span><small>{LINK_LABELS[link.kind]}</small><ArrowUpRight size={13}/></a>
      {embed && <button className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <><EyeOff size={13}/>Hide preview</> : <><Eye size={13}/>Preview</>}</button>}
      {onRemove && <button className="icon-button" aria-label={`Remove link ${link.label}`} disabled={busy} onClick={onRemove}><X size={14}/></button>}</div>
    {open && embed && <div className="slides-embed"><iframe src={embed} title={`${link.label} preview`} loading="lazy" allowFullScreen referrerPolicy="no-referrer"/><p className="muted small">The preview shows only when the deck is shared or published; otherwise open it in Google Slides.</p></div>}
  </li>;
}
function LinkRows({rows, setRows}) {
  const set = (i, key, value) => setRows(rows.map((r, j) => j === i ? {...r, [key]: value} : r));
  return <div className="link-rows">{rows.map((r, i) => <div key={i} className="link-input">
    <input aria-label={`Link ${i + 1} URL`} placeholder="https://docs.google.com/presentation/d/…" value={r.url} onChange={e => set(i, 'url', e.target.value)}/>
    <input aria-label={`Link ${i + 1} label`} placeholder="label (optional)" value={r.label} maxLength={80} onChange={e => set(i, 'label', e.target.value)}/>
    <button type="button" className="icon-button" aria-label={`Remove link ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X size={14}/></button>
  </div>)}<button type="button" className="text-button add-link" onClick={() => setRows([...rows, {url: '', label: ''}])}><Plus size={13}/>Add a link</button></div>;
}
function invalidLinks(rows) { return rows.filter(r => r.url.trim()).length !== cleanLinks(rows.filter(r => r.url.trim())).length; }

/** Shared projects plus the profiles and friends needed to show and add members. Refreshes on focus and every 30 s. */
function useSharedProjects(user) {
  const [state, setState] = useState({ready: false, error: '', projects: [], profiles: [], friends: []});
  const reload = useCallback(async () => {
    if (!cloud || !user) { setState({ready: true, error: '', projects: [], profiles: [], friends: []}); return; }
    try {
      const [projects, social] = await Promise.all([loadSharedProjects(), loadSocial()]);
      setState({ready: true, error: '', projects, profiles: social.profiles, friends: friendLists(social.friendships, user.id).friends});
    } catch (e) { setState(s => ({...s, ready: true, error: e.message})); }
  }, [user?.id]);
  useEffect(() => {
    reload();
    if (!cloud || !user) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 30000);
    window.addEventListener('focus', reload);
    return () => { clearInterval(timer); window.removeEventListener('focus', reload); };
  }, [reload]);
  return [state, setState, reload];
}

export function ProjectsPage({user, projects: privateProjects, papers, busy: libraryBusy, onSave, onOpenPaper, onAddPaper, onLogin, openRequest, onSharedProjects}) {
  const [activeId, setActiveId] = useState(null), [modal, setModal] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [working, setWorking] = useState(false);
  const [shared, setShared, reloadShared] = useSharedProjects(user);
  // Each member's version of each paper in the open shared project.
  const [versions, setVersions] = useState({project: null, rows: []});
  // Opened from a project tag elsewhere in the app; the app also keeps the shared list for those tags.
  useEffect(() => { if (openRequest?.id) setActiveId(openRequest.id); }, [openRequest]);
  useEffect(() => { onSharedProjects?.(shared.projects); }, [shared.projects]);
  const busy = libraryBusy || working;
  const projects = [...shared.projects, ...privateProjects];
  // The open project is looked up by id on every render, so it never goes stale.
  const active = projects.find(p => p.id === activeId) || projects[0] || null;
  const versionRows = active?.shared && versions.project === active.id ? versions.rows : [];
  const reloadVersions = useCallback(async () => { if (!active?.shared) return; try { const rows = await loadProjectShares(active.id); setVersions({project: active.id, rows}); } catch { /* not set up yet */ } }, [active?.id, active?.shared ? 1 : 0]);
  useEffect(() => { reloadVersions(); }, [reloadVersions, active?.shared?.version]);
  useEffect(() => { if (!active?.shared) return; const t = setInterval(() => { if (document.visibilityState === 'visible') reloadVersions(); }, 30000); window.addEventListener('focus', reloadVersions); return () => { clearInterval(t); window.removeEventListener('focus', reloadVersions); }; }, [reloadVersions]);
  const tiles = buildTiles(versionRows, user?.id);
  // Papers in a shared project: versions (one tile per paper) plus older references nobody re-added yet.
  const tileEntries = tiles.map(t => { const ref = {keys: t.versions[0].paper_keys, title: t.versions[0].paper?.title || ''}; return {ref, paper: findInLibrary(ref, papers)}; });
  const legacyEntries = active ? projectPaperEntries(active, papers).filter(e => !tiles.some(t => t.versions.some(v => v.paper_keys.some(k => e.ref.keys.includes(k))))) : [];
  const profile = id => shared.profiles.find(p => p.id === id) || (id === user?.id ? {id, email: user.email} : {id});
  async function attempt(fn) { setError(''); setNotice(''); try { await fn(); return true; } catch (e) { setError(e.message || 'Could not save the project.'); return false; } }
  /** Apply a change to one project. Shared saves that clash with a friend's edit reload and re-apply it. */
  const update = (project, fn) => attempt(async () => {
    const stamp = p => ({...fn(p), updatedAt: new Date().toISOString()});
    if (!project.shared) { await onSave(privateProjects.map(p => p.id === project.id ? stamp(p) : p)); return; }
    setWorking(true);
    try {
      let current = shared.projects.find(p => p.id === project.id) || project;
      for (let tries = 0; tries < 3; tries++) {
        const next = stamp(current);
        const version = await saveSharedProject(current.id, sharedData(next), current.shared.version);
        if (version) {
          const saved = {...next, shared: {...current.shared, version, updatedBy: user.id, updatedAt: next.updatedAt}};
          setShared(s => ({...s, projects: s.projects.map(p => p.id === saved.id ? saved : p)}));
          return;
        }
        current = await loadSharedProject(project.id); // a friend saved first: start again from theirs
        if (!current) throw new Error('This project is no longer shared with you.');
        setShared(s => ({...s, projects: s.projects.map(p => p.id === current.id ? current : p)}));
      }
      throw new Error('Friends are editing this project right now. Please try again.');
    } finally { setWorking(false); }
  });
  const withWork = fn => attempt(async () => { setWorking(true); try { await fn(); } finally { setWorking(false); } });
  async function shareProject(project) {
    if (!user) { onLogin(); return; }
    await withWork(async () => {
      const id = await createSharedProject(toSharedData(project, papers));
      await reloadShared();
      setActiveId(id);
      try { await onSave(privateProjects.filter(p => p.id !== project.id)); }
      catch { setNotice('The project is shared, but its private copy could not be removed. Delete the private copy yourself.'); return; }
      setNotice(`“${project.title}” is now shared. Add friends to it below.`);
    });
  }
  async function removeProject(project) {
    if (project.shared) await withWork(async () => { await deleteSharedProject(project.id); await reloadShared(); });
    else await attempt(() => onSave(privateProjects.filter(p => p.id !== project.id)));
    setActiveId(null); setModal(null);
  }
  const closeAfter = ok => { if (ok) setModal(null); };
  return <div className="groups-split projects-split">
    <aside className="group-list goal-panel" aria-label="Your projects">
      <div className="panel-title"><span><FolderKanban size={15}/>projects [{projects.length}]</span><button className="primary small-primary" disabled={busy} onClick={() => setModal({kind: 'new'})}><Plus size={14}/>New project</button></div>
      {projects.length ? <ul className="group-items" role="tablist" aria-orientation="vertical">{projects.map(p => { const g = projectProgress(p); return <li key={p.id}><button role="tab" aria-selected={p.id === active?.id} className={p.id === active?.id ? 'group-item chosen' : 'group-item'} onClick={() => setActiveId(p.id)}>
        <span className="group-item-name">{p.title}</span>
        <span className="project-item-meta"><small>{g.stage} · stage {g.stageIndex + 1}/{g.stageCount}</small><progress aria-label={`${p.title} progress`} max={100} value={g.pct}/><small>{g.pct}%</small></span>
        {(() => { const start = nextMeeting(p.meeting); return start && <span className="meeting-chip"><Clock size={11}/>{describeMeeting(p.meeting, start)}</span>; })()}
        {p.shared ? <span className="group-item-meta"><span className="stacked">{p.shared.members.slice(0, 4).map(id => <Avatar key={id} profile={profile(id)} size={20}/>)}</span><small><Users size={11}/> shared · {p.shared.members.length}</small></span> : <span className="private-tag"><Lock size={11}/>private</span>}
      </button></li>; })}</ul> : <p className="muted small">No projects yet. Start one from a template.</p>}
      {shared.error && shared.error !== GROUPS_SETUP && <p className="form-error small">Shared projects could not load: {shared.error}</p>}
    </aside>
    <section className="group-view">
      {error && <div className="alert error" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}
      {notice && <div className="alert" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16}/></button></div>}
      {!active ? <div className="empty"><FolderKanban/><h3>No projects yet</h3><p>A project tracks a piece of research through its workflow, links your papers and decks, and keeps dated snapshots of progress. Share it with friends to work on it together.</p><button className="primary" onClick={() => setModal({kind: 'new'})}><Plus size={15}/>New project</button></div>
        : <>
          <MembersBar project={active} user={user} busy={busy} profile={profile} friends={shared.friends} setupMissing={shared.error === GROUPS_SETUP}
            onShare={() => shareProject(active)} onLogin={onLogin}
            onSettings={() => setModal({kind: 'settings'})} onMeeting={() => setModal({kind: 'meeting'})}
/>
          <ProjectView key={active.id} tiles={tiles} legacyEntries={legacyEntries} onOpenTile={t => setModal({kind: 'versions', tile: t.id})} project={active} papers={papers} busy={busy} update={fn => update(active, fn)} onOpenPaper={onOpenPaper} onAddPaper={onAddPaper} setModal={setModal} profile={profile} me={user?.id}/>
        </>}
    </section>
    {/* Dialogs about a project render only while it exists: deleting one updates the list before the dialog closes. */}
    {modal?.kind === 'new' && <NewProjectModal busy={busy} onClose={() => setModal(null)} onCreate={async p => { if (await attempt(() => onSave([p, ...privateProjects]))) { setActiveId(p.id); setModal(null); } }}/>}
    {active && modal?.kind === 'edit' && <EditProjectModal project={active} busy={busy} onClose={() => setModal(null)} onSave={async next => closeAfter(await update(active, p => ({...p, title: next.title, description: next.description, stages: next.stages, currentStage: next.currentStage})))}/>}
    {active && modal?.kind === 'snapshot' && <SnapshotModal project={active} papers={papers} entries={active.shared ? [...tileEntries, ...legacyEntries] : null} busy={busy} onClose={() => setModal(null)} onSave={async snap => closeAfter(await update(active, p => ({...p, snapshots: [{...snap, by: user?.id || null}, ...(p.snapshots || [])]})))}/>}
    {active && modal?.kind === 'papers' && <LinkPapersModal project={active} papers={papers} mine={versionRows.filter(r => r.user_id === user?.id)} busy={busy} onClose={() => setModal(null)}
      onSave={async (ids, include) => {
        if (!active.shared) return closeAfter(await update(active, p => Array.isArray(p.paperRefs) ? {...p, paperRefs: mergePaperRefs(p.paperRefs || [], papers, [...(p.paperRefs || []).map(r => findInLibrary(r, papers)?.id).filter(Boolean), ...ids])} : {...p, paperIds: [...new Set([...(p.paperIds || []), ...ids])]}));
        // Shared project: each added paper becomes my version. My older references turn into versions too.
        closeAfter(await withWork(async () => {
          const mine = versionRows.filter(r => r.user_id === user.id);
          const legacyMine = (active.paperRefs || []).map(r => findInLibrary(r, papers)).filter(Boolean);
          for (const paper of [...ids.map(id => papers.find(p => p.id === id)), ...legacyMine]) if (paper && !mine.some(r => r.paper_id === String(paper.id))) await shareToProject(active.id, paper, include);
          if ((active.paperRefs || []).some(r => findInLibrary(r, papers))) await update(active, p => ({...p, paperRefs: (p.paperRefs || []).filter(r => !findInLibrary(r, papers))}));
          await reloadVersions(); await reloadShared();
        }));
      }}/>}
    {active && modal?.kind === 'removePaper' && <Modal title={modal.title} onClose={() => setModal(null)}><div className="modal-body"><p>{modal.body}</p><div className="modal-actions"><button onClick={() => setModal(null)}>Cancel</button><button className="danger" disabled={busy} onClick={async () => {
      const m = modal;
      const ok = m.what === 'library' ? await update(active, p => ({...p, paperIds: (p.paperIds || []).filter(id => id !== m.id)}))
        : m.what === 'ref' ? await update(active, p => ({...p, paperRefs: (p.paperRefs || []).filter(r => !(r.keys || []).some(k => m.keys.includes(k)))}))
        : await withWork(async () => { if (m.what === 'mine') await unshareFromProject(active.id, user.id, m.tile); else await removeProjectTile(active.id, m.tile); await reloadVersions(); await reloadShared(); });
      closeAfter(ok);
    }}>{modal.label}</button></div></div></Modal>}
    {active?.shared && modal?.kind === 'versions' && (() => { const tile = tiles.find(t => t.id === modal.tile); return tile && <PaperVersionsModal tile={tile} me={user?.id} profile={profile} library={papers} onClose={() => setModal(null)}
      onOpenPaper={p => { setModal(null); onOpenPaper(p); }} onAddPaper={p => { setModal(null); onAddPaper(p); }}
      onRemoveMine={v => withWork(async () => { await unshareFromProject(active.id, user.id, v.tile_id); await reloadVersions(); await reloadShared(); })}
      onTakeDown={active.shared.ownerId === user?.id ? v => withWork(async () => { await unshareFromProject(active.id, v.user_id, v.tile_id); await reloadVersions(); }) : null}/>; })()}
    {active && modal?.kind === 'delete' && <Modal title="Delete this project?" onClose={() => setModal(null)}><div className="modal-body"><p>Delete “{active.title}” with its workflow and {active.snapshots?.length || 0} snapshots{active.shared ? ' for everyone in it' : ''}? Papers stay in everyone's libraries.</p><div className="modal-actions"><button onClick={() => setModal(null)}>Keep project</button><button className="danger" disabled={busy} onClick={() => removeProject(active)}><Trash2 size={15}/>Delete project</button></div></div></Modal>}
    {active && modal?.kind === 'deleteSnapshot' && <Modal title="Delete this snapshot?" onClose={() => setModal(null)}><div className="modal-body"><p>Delete the snapshot from {day(modal.snapshot.at)}? This cannot be undone.</p><div className="modal-actions"><button onClick={() => setModal(null)}>Keep snapshot</button><button className="danger" disabled={busy} onClick={async () => closeAfter(await update(active, p => ({...p, snapshots: p.snapshots.filter(s => s.id !== modal.snapshot.id)})))}>Delete snapshot</button></div></div></Modal>}
    {active?.shared && modal?.kind === 'settings' && (() => { const owner = active.shared.ownerId === user?.id, nameOf = id => id === user?.id ? 'you' : displayName(profile(id)); return <Modal title={`${active.title}: settings`} wide onClose={() => setModal(null)}><div className="modal-body group-info">
      <RenameField label="project" value={active.title} canEdit={owner} maxLength={120} onSave={async n => { if (!(await update(active, p => ({...p, title: n})))) throw new Error('Could not rename the project.'); }}/>
      <div className="eyebrow">{active.shared.members.length} {active.shared.members.length === 1 ? 'member' : 'members'} · you're {owner ? 'the owner' : 'a member'} · everyone here can edit the project</div>
      <h3>Meeting time</h3>
      {active.meeting || owner ? <MeetingSummary compact item={{id: active.id, name: active.title}} meeting={active.meeting} canEdit={owner} onEdit={() => setModal({kind: 'meeting'})}/> : <p className="muted small">No meeting time set. The owner can add one.</p>}
      <h3>Members</h3>
      <ul className="member-row member-list" aria-label="Project members">{[...active.shared.members].sort((a, b) => (b === active.shared.ownerId) - (a === active.shared.ownerId)).map(id => <li key={id} className={id === active.shared.ownerId ? 'member-chip owner' : 'member-chip'}><Avatar profile={profile(id)} size={24}/><span>{nameOf(id)}</span>{id === active.shared.ownerId && <span className="role-badge"><Crown size={11}/>owner</span>}
        {owner && id !== user?.id && <button className="icon-button" aria-label={`Remove ${displayName(profile(id))} from project`} disabled={busy} onClick={() => setModal({kind: 'removeMember', member: id})}><X size={13}/></button>}</li>)}</ul>
      {owner ? <div className="group-actions"><span className="share-buttons">{shared.friends.length ? <button disabled={busy} onClick={() => setModal({kind: 'people'})}><UserPlus size={15}/>Add people</button> : <span className="muted small">No friends to add yet.</span>}<button disabled={busy} onClick={() => setModal({kind: 'invite'})}><Mail size={15}/>Invite by email</button></span></div>
        : <p className="muted small">Only the owner adds or removes people.</p>}
      <div className="modal-actions group-info-actions">{owner ? <button className="danger" disabled={busy} onClick={() => setModal({kind: 'delete'})}><Trash2 size={15}/>Delete project</button> : <button disabled={busy} onClick={() => setModal({kind: 'leave'})}><LogOut size={15}/>Leave project</button>}<button onClick={() => setModal(null)}>Done</button></div>
    </div></Modal>; })()}
    {active && modal?.kind === 'meeting' && <MeetingEditor title={`Meeting time for ${active.title}`} meeting={active.meeting} onClose={() => setModal(active.shared ? {kind: 'settings'} : null)} onSave={async m => { if (!(await update(active, p => ({...p, meeting: m})))) throw new Error('Could not save the meeting.'); }}/>}
    {active?.shared && modal?.kind === 'invite' && <InviteDialog kind="project" target={active.id} targetName={active.title} inviterName={displayName(profile(user?.id))} onClose={() => { setModal({kind: 'settings'}); reloadShared(); }}/>}
    {active?.shared && modal?.kind === 'people' && <FriendPicker title={`Add people to ${active.title}`} what="project" friends={shared.friends} members={active.shared.members} profile={profile} onClose={() => setModal({kind: 'settings'})} onAdd={async id => { await addProjectMember(active.id, id); await reloadShared(); }}/>}
    {active?.shared && modal?.kind === 'removeMember' && <Modal title="Remove from project?" onClose={() => setModal(null)}><div className="modal-body"><p>Remove {displayName(profile(modal.member))} from “{active.title}”? Their own library is not affected.</p><div className="modal-actions"><button onClick={() => setModal(null)}>Cancel</button><button className="danger" disabled={busy} onClick={async () => closeAfter(await withWork(async () => { await removeProjectMember(active.id, modal.member); await reloadShared(); }))}>Remove</button></div></div></Modal>}
    {active?.shared && modal?.kind === 'leave' && <Modal title="Leave this project?" onClose={() => setModal(null)}><div className="modal-body"><p>Leave “{active.title}”? You will no longer see it unless the owner adds you again.</p><div className="modal-actions"><button onClick={() => setModal(null)}>Stay</button><button className="danger" disabled={busy} onClick={async () => { if (await withWork(async () => { await removeProjectMember(active.id, user.id); await reloadShared(); })) { setActiveId(null); setModal(null); } }}><LogOut size={15}/>Leave project</button></div></div></Modal>}
  </div>;
}

/** Who is on the project, and the controls to share it, add friends, remove people, or leave. */
function MembersBar({project, user, busy, setupMissing, profile, onShare, onLogin, onSettings, onMeeting}) {
  if (!project.shared) return <div className="members-bar private goal-panel">
    <span><Lock size={14}/> Private project: only you can see it.</span>
    {!cloud ? <small className="muted">Sharing needs an account (see README).</small>
      : !user ? <button disabled={busy} onClick={onLogin}><UserPlus size={14}/>Sign in to share with friends</button>
      : setupMissing ? <small className="muted">Run supabase/groups.sql to share projects.</small>
      : <button className="primary" disabled={busy} onClick={onShare}><Share2 size={14}/>Share with friends</button>}
    <MeetingSummary item={{id: project.id, name: project.title}} meeting={project.meeting} canEdit onEdit={onMeeting}/>
  </div>;
  const owner = project.shared.ownerId === user?.id, members = project.shared.members;
  const editor = project.shared.updatedBy && profile(project.shared.updatedBy);
  const nameOf = id => id === user?.id ? 'you' : displayName(profile(id));
  return <div className="group-head members-bar goal-panel">
    <div className="group-head-top"><div className="eyebrow"><Users size={12}/> shared project · {members.length} {members.length === 1 ? 'member' : 'members'} · everyone here can edit{editor ? ` · last edit by ${nameOf(project.shared.updatedBy)}` : ''}</div>
      <button onClick={onSettings}><Settings size={15}/>Project settings</button></div>
    <button className="member-stack" aria-label={`${members.length} members: open project settings`} onClick={onSettings}><span className="stacked">{members.slice(0, 6).map(id => <Avatar key={id} profile={profile(id)} size={26}/>)}</span>{members.length > 6 && <small>+{members.length - 6}</small>}<small>{members.map(nameOf).slice(0, 3).join(', ')}{members.length > 3 ? ` and ${members.length - 3} more` : ''}</small></button>
    <MeetingSummary item={{id: project.id, name: project.title}} meeting={project.meeting} canEdit={owner} onEdit={onMeeting}/>
  </div>;
}

function ProjectView({project, papers, busy, update, onOpenPaper, onAddPaper, setModal, profile, me, tiles = [], legacyEntries, onOpenTile}) {
  const g = projectProgress(project);
  const [viewStage, setViewStage] = useState(project.currentStage), [task, setTask] = useState(''), [link, setLink] = useState({url: '', label: ''}), [linkError, setLinkError] = useState('');
  const stage = project.stages.find(s => s.id === viewStage) || project.stages[g.stageIndex];
  const linked = project.shared ? legacyEntries : projectPaperEntries(project, papers);
  const paperCount = linked.length + (project.shared ? tiles.length : 0);
  const canDelete = !project.shared;
  const template = PROJECT_TEMPLATES.find(t => t.id === project.template);
  const setTasks = fn => update(p => ({...p, stages: p.stages.map(s => s.id === stage.id ? {...s, tasks: fn(s.tasks)} : s)}));
  return <>
    <div className="group-head goal-panel">
      <div className="group-head-top"><div><div className="eyebrow">{template?.name || 'project'} · started {day(project.createdAt)} · {project.snapshots?.length || 0} snapshots</div><RenameField label="project" value={project.title} canEdit={!project.shared || project.shared.ownerId === me} maxLength={120} onSave={async n => { if (!(await update(p => ({...p, title: n})))) throw new Error('Could not rename the project.'); }}/>{project.description && <p className="project-description">{project.description}</p>}</div>
        <div className="head-buttons"><button className="primary" disabled={busy} onClick={() => setModal({kind: 'snapshot'})}><Camera size={15}/>Take snapshot</button><button disabled={busy} onClick={() => setModal({kind: 'edit'})}><Pencil size={14}/>Edit</button>{canDelete && <button className="danger icon-only" aria-label="Delete project" disabled={busy} onClick={() => setModal({kind: 'delete'})}><Trash2 size={15}/></button>}</div></div>
      <div className="goal-meter"><progress aria-label="Project progress" max={100} value={g.pct}/><span className="goal-meter-text"><strong>{g.done}/{g.total}</strong> tasks · {g.pct}% · now in <b>{g.stage}</b></span></div>
    </div>

    <section className="goal-panel">
      <div className="panel-title"><span><FolderKanban size={15}/>workflow</span><small className="muted">click a stage to see its tasks</small></div>
      <ol className="workflow" aria-label="Workflow stages">{project.stages.map((s, i) => { const done = s.tasks.length > 0 && s.tasks.every(x => x.done), current = s.id === project.currentStage;
        return <li key={s.id} className={`${current ? 'current' : ''} ${i < g.stageIndex ? 'past' : ''} ${done ? 'done' : ''} ${s.id === stage?.id ? 'viewing' : ''}`}><button onClick={() => setViewStage(s.id)} aria-current={current ? 'step' : undefined}><span className="step-dot">{done ? <Check size={12}/> : i + 1}</span><span className="step-name">{s.name}</span><small>{s.tasks.filter(x => x.done).length}/{s.tasks.length}</small></button></li>; })}</ol>
      {stage && <div className="stage-detail">
        <div className="stage-detail-head"><h3>{stage.name}</h3>{stage.id === project.currentStage ? <span className="current-badge">current stage</span> : <button disabled={busy} onClick={() => update(p => ({...p, currentStage: stage.id}))}>Make this the current stage</button>}</div>
        <ul className="task-list">{stage.tasks.map(x => <li key={x.id} className={x.done ? 'done' : ''}><label><input type="checkbox" checked={x.done} disabled={busy} onChange={() => setTasks(ts => ts.map(y => y.id === x.id ? {...y, done: !y.done} : y))}/><span>{x.text}</span></label><button className="icon-button" aria-label={`Delete task ${x.text}`} disabled={busy} onClick={() => setTasks(ts => ts.filter(y => y.id !== x.id))}><X size={13}/></button></li>)}
          {!stage.tasks.length && <li className="muted small">No tasks in this stage yet.</li>}</ul>
        <form className="inline-form" onSubmit={e => { e.preventDefault(); const text = task.trim(); if (!text) return; setTasks(ts => [...ts, {id: uid(), text: text.slice(0, 200), done: false}]).then(() => setTask('')); }}><input aria-label={`New task for ${stage.name}`} placeholder="add a task…" value={task} onChange={e => setTask(e.target.value)}/><button disabled={busy || !task.trim()} type="submit"><Plus size={14}/>Add</button></form>
      </div>}
    </section>

    <div className="project-columns">
      <section className="goal-panel">
        <div className="panel-title"><span><LinkIcon size={15}/>links & decks</span></div>
        {project.links.length ? <ul className="link-list">{project.links.map((l, i) => <LinkChip key={l.url + i} link={l} busy={busy} onRemove={() => update(p => ({...p, links: p.links.filter((_, j) => j !== i)}))}/>)}</ul> : <p className="muted small">Add your Google Slides deck, docs, Overleaf, repo, or notebook.</p>}
        <form className="link-add" onSubmit={e => { e.preventDefault(); const clean = cleanLinks([link]); if (!clean.length) { setLinkError('Use a full http or https link.'); return; } setLinkError(''); update(p => ({...p, links: [...p.links, ...clean].slice(0, 20)})).then(() => setLink({url: '', label: ''})); }}>
          <input aria-label="Link URL" placeholder="paste a Google Slides, Docs, GitHub… link" value={link.url} onChange={e => setLink({...link, url: e.target.value})}/>
          <div className="inline-form"><input aria-label="Link label" placeholder="label (optional)" maxLength={80} value={link.label} onChange={e => setLink({...link, label: e.target.value})}/><button disabled={busy || !link.url.trim()} type="submit"><Plus size={14}/>Add link</button></div>
          {linkError && <p className="form-error small" role="alert">{linkError}</p>}
        </form>
      </section>
      <section className="goal-panel">
        <div className="panel-title"><span><BookOpen size={15}/>papers [{paperCount}]</span><button className="text-button" disabled={busy} onClick={() => setModal({kind: 'papers'})}>Add papers</button></div>
        {project.shared && tiles.length > 0 && <ul className="project-papers project-tiles">{tiles.map(t => { const v = t.versions[0], title = v.paper?.title || 'Untitled', mineV = t.versions.find(x => x.user_id === me), owner = project.shared.ownerId === me;
          return <li key={t.id} className="paper-row"><button className="related version-row" aria-label={`${title}: ${t.versions.length} ${t.versions.length === 1 ? 'version' : 'versions'}`} onClick={() => onOpenTile(t)}>
          <span><strong>{title}</strong><small>{t.versions.map(x => x.user_id === me ? 'you' : displayName(profile(x.user_id))).slice(0, 3).join(', ')}{t.versions.length > 3 ? ` +${t.versions.length - 3}` : ''} · {t.versions.length}/{MAX_SHARERS} {t.versions.length === 1 ? 'version' : 'versions'}</small></span>
          <span className="stacked">{t.versions.slice(0, 4).map(x => <Avatar key={x.user_id} profile={profile(x.user_id)} id={x.user_id} size={22}/>)}</span></button>
          <RowMenu label={`More actions for ${title}`} items={[
            mineV && {label: 'Remove my version', danger: true, onClick: () => setModal({kind: 'removePaper', what: 'mine', tile: t.id, title: 'Remove your version?', label: 'Remove', body: `Remove your version of “${title}” from this project? Members lose access to your notes and PDF for it.`})},
            owner && t.versions.some(x => x.user_id !== me) && {label: 'Remove for everyone', danger: true, onClick: () => setModal({kind: 'removePaper', what: 'tile', tile: t.id, title: 'Remove this paper for everyone?', label: 'Remove for everyone', body: `Remove “${title}” and all ${t.versions.length} versions from this project? Everyone's own libraries are not affected.`})},
          ].filter(Boolean)}/></li>; })}</ul>}
        {linked.length ? <ul className="project-papers">{linked.map(({ref, paper}, i) => { const title = paper?.title || ref.title || 'Untitled paper';
          const remove = project.shared || Array.isArray(project.paperRefs) ? {what: 'ref', keys: ref.keys} : {what: 'library', id: paper?.id};
          return <li key={(ref.keys[0] || ref.title) + i} className="paper-row">{paper
          ? <button className="related" onClick={() => onOpenPaper(paper)}><span><strong>{paper.title}</strong><small>{[shortAuthors(paper.authors || ''), paper.year, paper.status].filter(Boolean).join(' · ')}</small></span><ArrowUpRight size={15}/></button>
          : <div className="related not-mine"><span><strong>{ref.title || 'Untitled paper'}</strong><small>{[shortAuthors(ref.authors || ''), ref.year, 'not in your library'].filter(Boolean).join(' · ')}</small></span>
              <span className="ref-actions">{safeUrl(ref.url) && <a href={safeUrl(ref.url)} target="_blank" rel="noreferrer" aria-label={`Open ${ref.title}`}><ArrowUpRight size={15}/></a>}<button className="text-button" disabled={busy} onClick={() => onAddPaper(ref)}><Plus size={13}/>Add to my library</button></span></div>}
          <RowMenu label={`More actions for ${title}`} items={[{label: 'Remove from project', danger: true, onClick: () => setModal({kind: 'removePaper', ...remove, title: 'Remove this paper?', label: 'Remove', body: `Remove “${title}” from this project? It stays in your library.`})}]}/></li>; })}</ul> : !(project.shared && tiles.length) && <p className="muted small">Add papers from your library that this project builds on.{project.shared ? ' Each member adds their own version; up to 10 people per paper.' : ''}</p>}
      </section>
    </div>

    <section className="snapshots">
      <div className="section-heading"><h2><History size={16}/> snapshots <span>[{project.snapshots?.length || 0}]</span></h2></div>
      {project.snapshots?.length ? <ol className="snapshot-list">{project.snapshots.map(s => <SnapshotCard key={s.id} snapshot={s} busy={busy} onDelete={() => setModal({kind: 'deleteSnapshot', snapshot: s})}/>)}</ol>
        : <div className="empty"><Camera/><h3>No snapshots yet</h3><p>A snapshot records where the project stands today: the stage, task progress, a short write-up, and links such as this week's slides.</p><button className="primary" disabled={busy} onClick={() => setModal({kind: 'snapshot'})}><Camera size={15}/>Take the first snapshot</button></div>}
    </section>
  </>;
}

function SnapshotCard({snapshot: s, busy, onDelete}) {
  const st = s.state || {};
  return <li className="goal-panel snapshot-card" aria-label={`Snapshot ${s.title || day(s.at)}`}>
    <div className="snapshot-head"><div><div className="eyebrow">{day(s.at)} · stage {st.stageIndex + 1}/{st.stageCount} · {st.stage}</div><h3>{s.title || `Snapshot ${day(s.at)}`}</h3></div><button className="icon-button" aria-label="Delete snapshot" disabled={busy} onClick={onDelete}><Trash2 size={14}/></button></div>
    <div className="snapshot-state"><span><b>{st.done}/{st.total}</b> tasks ({st.pct}%)</span>{st.papers > 0 && <span><b>{st.papersRead}/{st.papers}</b> papers read</span>}
      <span className="stage-strip" aria-hidden="true">{(st.stages || []).map((x, i) => <i key={i} title={`${x.name}: ${x.done}/${x.total}`} className={i < st.stageIndex ? 'past' : i === st.stageIndex ? 'current' : ''}/>)}</span></div>
    {SNAPSHOT_SECTIONS.filter(([key]) => s.sections?.[key]).map(([key, label]) => <section key={key}><h4>{label}</h4><Points text={s.sections[key]}/></section>)}
    {s.links?.length > 0 && <ul className="link-list">{s.links.map((l, i) => <LinkChip key={l.url + i} link={l}/>)}</ul>}
  </li>;
}

function SnapshotModal({project, papers, entries, busy, onClose, onSave}) {
  const [title, setTitle] = useState(''), [sections, setSections] = useState({}), [rows, setRows] = useState([{url: '', label: ''}]), [error, setError] = useState('');
  const g = projectProgress(project);
  return <Modal title="Take a snapshot" wide dismissBackdrop={false} onClose={() => { if (!busy) onClose(); }}><form className="modal-body" onSubmit={e => { e.preventDefault();
      if (invalidLinks(rows)) { setError('Every link needs a full http or https address.'); return; }
      if (!title.trim() && !Object.values(sections).some(v => v.trim()) && !rows.some(r => r.url.trim())) { setError('Write at least a title, one section, or a link.'); return; }
      onSave(captureSnapshot(project, papers, {title, sections, links: rows}, undefined, entries));
    }}>
    <p className="muted small">Records today's state with your notes: stage <b>{g.stage}</b> ({g.stageIndex + 1}/{g.stageCount}), <b>{g.done}/{g.total}</b> tasks done.</p>
    <label>Title<input aria-label="Snapshot title" placeholder={`Week of ${day(new Date().toISOString())}`} maxLength={120} value={title} onChange={e => setTitle(e.target.value)}/></label>
    {SNAPSHOT_SECTIONS.map(([key, label, hint]) => <label key={key}>{label}<textarea aria-label={label} rows={key === 'summary' ? 2 : 3} placeholder={hint} value={sections[key] || ''} onChange={e => setSections({...sections, [key]: e.target.value})}/></label>)}
    <fieldset className="snapshot-links"><legend>Links <span className="muted">(slides for this update, docs, results…)</span></legend><LinkRows rows={rows} setRows={setRows}/></fieldset>
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy} type="submit"><Camera size={15}/>Save snapshot</button></div>
  </form></Modal>;
}

function NewProjectModal({busy, onClose, onCreate}) {
  const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [templateId, setTemplateId] = useState('research-paper');
  return <Modal title="New project" wide onClose={() => { if (!busy) onClose(); }}><form className="modal-body" onSubmit={e => { e.preventDefault(); if (!title.trim()) return; onCreate(newProject({title, description, templateId})); }}>
    <label>Project name<input aria-label="Project name" required maxLength={120} placeholder="e.g. Sparse attention on CIM accelerators" value={title} onChange={e => setTitle(e.target.value)}/></label>
    <label>Description <span className="muted">(optional)</span><textarea aria-label="Project description" rows={2} maxLength={600} value={description} onChange={e => setDescription(e.target.value)}/></label>
    <fieldset className="template-picker"><legend>Start from a template</legend>{PROJECT_TEMPLATES.map(t => <label key={t.id} className={t.id === templateId ? 'template-card chosen' : 'template-card'}>
      <input type="radio" name="template" value={t.id} checked={t.id === templateId} onChange={() => setTemplateId(t.id)}/>
      <strong>{t.name}</strong><small>{t.blurb}</small><span className="template-stages">{t.stages.map(s => s.name).join(' → ')}</span></label>)}</fieldset>
    <div className="modal-actions"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !title.trim()} type="submit"><Plus size={15}/>Create project</button></div>
  </form></Modal>;
}

function EditProjectModal({project, busy, onClose, onSave}) {
  const [title, setTitle] = useState(project.title), [description, setDescription] = useState(project.description || ''), [stages, setStages] = useState(project.stages), [error, setError] = useState('');
  const move = (i, d) => { const next = [...stages]; [next[i], next[i + d]] = [next[i + d], next[i]]; setStages(next); };
  return <Modal title="Edit project" wide dismissBackdrop={false} onClose={() => { if (!busy) onClose(); }}><form className="modal-body" onSubmit={e => { e.preventDefault();
      const named = stages.map(s => ({...s, name: s.name.trim()})).filter(s => s.name);
      if (!title.trim()) { setError('Please name the project.'); return; }
      if (!named.length) { setError('Keep at least one stage.'); return; }
      onSave({...project, title: title.trim(), description: description.trim(), stages: named, currentStage: named.some(s => s.id === project.currentStage) ? project.currentStage : named[0].id});
    }}>
    <label>Project name<input aria-label="Project name" maxLength={120} value={title} onChange={e => setTitle(e.target.value)}/></label>
    <label>Description<textarea aria-label="Project description" rows={2} maxLength={600} value={description} onChange={e => setDescription(e.target.value)}/></label>
    <fieldset className="stage-editor"><legend>Workflow stages <span className="muted">(tasks stay with their stage)</span></legend>
      {stages.map((s, i) => <div key={s.id} className="stage-row"><span className="step-dot">{i + 1}</span><input aria-label={`Stage ${i + 1} name`} maxLength={60} value={s.name} onChange={e => setStages(stages.map(x => x.id === s.id ? {...x, name: e.target.value} : x))}/>
        <button type="button" className="icon-button" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={15}/></button>
        <button type="button" className="icon-button" aria-label={`Move ${s.name} down`} disabled={i === stages.length - 1} onClick={() => move(i, 1)}><ChevronDown size={15}/></button>
        <button type="button" className="icon-button" aria-label={`Remove stage ${s.name}`} onClick={() => setStages(stages.filter(x => x.id !== s.id))}><X size={15}/></button></div>)}
      <button type="button" className="text-button add-link" onClick={() => setStages([...stages, {id: uid(), name: 'New stage', tasks: []}])}><Plus size={13}/>Add a stage</button>
    </fieldset>
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy} type="submit">Save project</button></div>
  </form></Modal>;
}

/** Add papers from my library. Papers already in the project are greyed out; removing happens from the ⋯ menu on the project's list. */
function LinkPapersModal({project, papers, mine = [], busy, onClose, onSave}) {
  const already = new Set(Array.isArray(project.paperRefs) || project.shared
    ? [...mine.map(r => papers.find(p => String(p.id) === r.paper_id)?.id), ...(project.paperRefs || []).map(r => findInLibrary(r, papers)?.id)].filter(Boolean)
    : project.paperIds || []);
  const [adding, setAdding] = useState(() => new Set()), [query, setQuery] = useState(''), [include, setInclude] = useState({...SHARE_ALL});
  const shown = papers.filter(p => paperMatches(p, query)).sort((a, b) => already.has(a.id) - already.has(b.id));
  const toggle = id => setAdding(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const sharing = [include.pdf && 'PDF', include.notes && 'notes', include.ratings && 'ratings'].filter(Boolean);
  return <Modal title="Add papers to this project" wide onClose={() => { if (!busy) onClose(); }}><div className="modal-body">
    {project.shared && <details className="share-collapsed"><summary>Sharing with your version: <b>{sharing.length ? `summary + ${sharing.join(', ')}` : 'summary only'}</b></summary>
      <ShareOptions value={include} onChange={setInclude} note={`Members see your version of each paper you add: the summary always, plus what's ticked. Up to ${MAX_SHARERS} people can add the same paper.`}/></details>}
    <label className="search picker-search"><Search size={16}/><input aria-label="Search your library" placeholder="search title, authors, venue, topic… (partial words work)" value={query} onChange={e => setQuery(e.target.value)} autoFocus/></label>
    <ul className="paper-checklist">{shown.map(p => { const inside = already.has(p.id), on = adding.has(p.id); return <li key={p.id}><label className={inside ? 'picker-row in-project' : on ? 'picker-row on' : 'picker-row'}>
      <input type="checkbox" checked={inside || on} disabled={inside} onChange={() => toggle(p.id)}/><span><strong>{p.title}</strong><small>{[p.venue, p.year, p.status].filter(Boolean).join(' · ')}{inside ? ' · in project' : ''}</small></span></label></li>; })}
      {!shown.length && <li className="muted">No papers match “{query}”.</li>}</ul>
    <p className="muted small">To take a paper out, use the ⋯ menu on it in the project's paper list.</p>
    <div className="modal-actions"><button onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !adding.size} onClick={() => onSave([...adding], include)}>{adding.size ? `Add ${adding.size} ${adding.size === 1 ? 'paper' : 'papers'}` : 'Add papers'}</button></div>
  </div></Modal>;
}

/** A small "⋯" menu with actions for one row. */
function RowMenu({label, items}) {
  const [open, setOpen] = useState(false), ref = useRef();
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', outside); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!items.length) return null;
  return <div className="row-menu" ref={ref}><button className="icon-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><MoreHorizontal size={16}/></button>
    {open && <ul className="project-menu row-menu-list" role="menu">{items.map(it => <li key={it.label}><button role="menuitem" className={it.danger ? 'danger' : ''} onClick={() => { setOpen(false); it.onClick(); }}>{it.label}</button></li>)}</ul>}
  </div>;
}

/**
 * Project tags for a paper. One project: a chip that opens it. Several: "N projects", which opens a list.
 * `inline` lists every project as its own chip (used in the paper details).
 */
export function ProjectChips({projects, onOpen, inline = false}) {
  const [open, setOpen] = useState(false), ref = useRef();
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', outside); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!projects.length) return null;
  const chip = p => <button key={p.id} type="button" className="project-chip" aria-label={`Open project “${p.title}”`} title={`Open project “${p.title}”`} onClick={() => onOpen(p)}><FolderKanban size={12}/><span>{p.title}</span>{p.shared && <Users size={11} aria-label="shared"/>}</button>;
  if (inline || projects.length === 1) return <div className="project-chips">{projects.map(chip)}</div>;
  return <div className="project-chips" ref={ref}>
    <button type="button" className="project-chip" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><FolderKanban size={12}/><span>{projects.length} projects</span><ChevronDown size={12}/></button>
    {open && <ul className="project-menu" role="menu" aria-label="Projects with this paper">{projects.map(p => { const g = projectProgress(p); return <li key={p.id}><button role="menuitem" onClick={() => { setOpen(false); onOpen(p); }}><FolderKanban size={13}/><span><strong>{p.title}</strong><small>{g.stage} · {g.pct}%{p.shared ? ' · shared' : ''}</small></span></button></li>; })}</ul>}
  </div>;
}
