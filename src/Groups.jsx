import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Users, UserPlus, Check, X, Plus, Trash2, LogOut, Share2, ArrowUpRight, RefreshCw, BookOpen, Crown, Search, FilePlus, ShieldCheck, ShieldPlus, ShieldMinus} from 'lucide-react';
import {Modal, Points} from './ui';
import {safeUrl, shortAuthors} from './research';
import {loadSocial, setMemberRole, setHandle, syncProfile, requestFriend, respondFriend, removeFriend, createGroup, deleteGroup, addMember, removeMember, loadShares, sharesOf, sharePaper, unshare, GROUPS_SETUP} from './social';
import {MAX_SHARERS, memberActions, roleLabel, buildTiles, inLibrary, friendLists, handleProblem, cleanHandle, displayName, initials, avatarColor, avatarUrl, shareKeys} from './social-core';

/** A round photo (or initials) for one reader. */
export function Avatar({profile,id,size=30,title}){
 const [broken,setBroken]=useState(false),src=avatarUrl(profile);
 return <span className={`person ${avatarColor(id||profile?.id)}`} style={{width:size,height:size,fontSize:Math.round(size*.38)}} title={title||displayName(profile)} aria-hidden="true">{src&&!broken?<img src={src} alt="" referrerPolicy="no-referrer" onError={()=>setBroken(true)}/>:initials(profile)}</span>;
}
const when=iso=>iso?new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';

function useSocial(user){
 const [state,setState]=useState({loading:true,error:'',profiles:[],friendships:[],groups:[],members:[]});
 const refresh=useCallback(async()=>{try{const next=await loadSocial();setState({...next,loading:false,error:''});}catch(e){setState(s=>({...s,loading:false,error:e.message}));}},[]);
 useEffect(()=>{if(user)refresh();},[user?.id,refresh]);
 return [state,refresh];
}

/** State and actions shared by the Friends and Groups pages. */
function useCircle(user){
 const [social,refresh]=useSocial(user);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(null);
 const me=user?.id;
 const profile=id=>social.profiles.find(p=>p.id===id)||(id===me?{id,email:user.email}:{id});
 const tag=id=>{const p=profile(id);return p.handle?`@${p.handle}`:p.email||'';};
 const lists=friendLists(social.friendships,me);
 async function act(fn){setBusy(true);setError('');setNotice('');try{const message=await fn();await refresh();if(message)setNotice(message);}catch(e){setError(e.message||'Something went wrong.');}finally{setBusy(false);}}
 const gate=!user?'signin':social.loading?'loading':social.error===GROUPS_SETUP?'setup':null;
 return {social,refresh,busy,error,setError,notice,setNotice,confirm,setConfirm,me,profile,tag,act,gate,...lists};
}
function Gate({gate,onLogin}){
 if(gate==='signin')return <div className="empty groups-empty"><Users/><h3>Sign in to read with friends</h3><p>Friends and groups need an account: add friends by user ID or email, make a group, and share paper summaries with it.</p><button className="primary" onClick={onLogin}>Log in</button></div>;
 if(gate==='loading')return <div className="empty"><Users/><h3>Loading friends and groups…</h3></div>;
 return <div className="empty groups-empty"><Users/><h3>Groups are not set up yet</h3><p>Run <code>supabase/groups.sql</code> once in your Supabase SQL editor, then reload.</p></div>;
}
function Feedback({c}){
 return <>{c.error&&<div className="alert error" role="alert">{c.error}<button aria-label="Dismiss error" onClick={()=>c.setError('')}><X size={16}/></button></div>}
  {c.notice&&<div className="alert" role="status">{c.notice}<button aria-label="Dismiss message" onClick={()=>c.setNotice('')}><X size={16}/></button></div>}</>;
}
function ConfirmDialog({c}){
 if(!c.confirm)return null;
 return <Modal title={c.confirm.title} onClose={()=>c.setConfirm(null)}><div className="modal-body"><p>{c.confirm.body}</p><div className="modal-actions"><button onClick={()=>c.setConfirm(null)}>Cancel</button><button className="danger" disabled={c.busy} onClick={()=>{const x=c.confirm;c.setConfirm(null);c.act(()=>x.run());}}>{c.confirm.label}</button></div></div></Modal>;
}
function PersonRow({c,id,detail,children}){
 const p=c.profile(id);
 return <li><Avatar profile={p}/><span><strong>{displayName(p)}</strong><small>{detail??c.tag(id)}</small></span>{children}</li>;
}

export function FriendsPage({user,onLogin}){
 const c=useCircle(user);
 const [target,setTarget]=useState(''),[editingId,setEditingId]=useState(null),[copied,setCopied]=useState(false);
 const {social,me,busy,act,refresh,friends,incoming,outgoing}=c;
 const myId=social.profiles.find(p=>p.id===me)?.handle;
 // A brand-new account may not have its profile (and user ID) yet: create it once, then reload.
 const askedProfile=useRef(false);
 useEffect(()=>{if(user&&!social.loading&&!social.error&&!myId&&!askedProfile.current){askedProfile.current=true;syncProfile().then(refresh).catch(()=>{});}},[user,social.loading,social.error,myId,refresh]);
 if(c.gate)return <Gate gate={c.gate} onLogin={onLogin}/>;
 const name=id=>displayName(c.profile(id));
 return <div className="friends-layout">
  <aside className="goal-panel friends-side">
   <div className="panel-title"><span><UserPlus size={15}/>add a friend</span><button className="icon-button" aria-label="Refresh friends" onClick={()=>act(async()=>{})}><RefreshCw size={15}/></button></div>
   <div className="my-id">
    <span className="tiles-label">your user ID</span>
    {editingId===null?<div className="my-id-row"><code aria-label="Your user ID">{myId?`@${myId}`:'assigning…'}</code>{myId&&<button className="text-button" onClick={()=>navigator.clipboard?.writeText(myId).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),1500);}).catch(()=>{})}>{copied?<><Check size={13}/>Copied</>:'Copy'}</button>}{myId&&<button className="text-button" onClick={()=>setEditingId(myId)}>Change</button>}</div>
    :<form className="inline-form" onSubmit={e=>{e.preventDefault();const problem=handleProblem(editingId);if(problem){c.setError(problem);return;}act(async()=>{const saved=await setHandle(cleanHandle(editingId));setEditingId(null);return `Your user ID is now @${saved}.`;});}}>
     <input aria-label="New user ID" value={editingId} maxLength={21} autoFocus onChange={e=>setEditingId(e.target.value)}/>
     <button className="primary" disabled={busy} type="submit">Save</button><button type="button" disabled={busy} onClick={()=>setEditingId(null)}>Cancel</button>
    </form>}
    <p className="muted small">Share it so friends can send you a request.</p>
   </div>
   <form className="inline-form" onSubmit={e=>{e.preventDefault();if(!target.trim())return;act(async()=>{const status=await requestFriend(target.trim());setTarget('');return status==='accepted'?'You are now friends.':status==='pending'?'Friend request sent. They will see it on their Friends page.':'You are already friends.';});}}>
    <input aria-label="Friend's user ID or email" placeholder="@user_id or email" value={target} onChange={e=>setTarget(e.target.value)} required autoCapitalize="none" spellCheck={false}/>
    <button className="primary" disabled={busy} type="submit">Add</button>
   </form>
   <p className="muted small">Ask for their user ID (shown on their Friends page), or use their email. They need to have signed in once.</p>
  </aside>
  <section className="friends-main">
   <Feedback c={c}/>
   {incoming.length>0&&<div className="goal-panel"><div className="panel-title"><span><UserPlus size={15}/>requests for you [{incoming.length}]</span></div><ul className="people">{incoming.map(id=><PersonRow key={id} c={c} id={id}><button className="primary" disabled={busy} aria-label={`Accept ${name(id)}`} onClick={()=>act(async()=>{await respondFriend(id,true);return `You and ${name(id)} are now friends.`;})}><Check size={14}/>Accept</button><button disabled={busy} aria-label={`Decline ${name(id)}`} onClick={()=>act(()=>respondFriend(id,false))}>Decline</button></PersonRow>)}</ul></div>}
   <div className="goal-panel"><div className="panel-title"><span><Users size={15}/>friends [{friends.length}]</span></div>
    {friends.length?<ul className="people">{friends.map(id=><PersonRow key={id} c={c} id={id}><button className="icon-button" aria-label={`Remove friend ${name(id)}`} disabled={busy} onClick={()=>c.setConfirm({title:'Remove friend?',body:`Remove ${name(id)} from your friends? They stay in groups they already joined.`,label:'Remove friend',run:()=>removeFriend(me,id)})}><X size={16}/></button></PersonRow>)}</ul>:<p className="muted">No friends yet. Add someone by user ID or email.</p>}
   </div>
   {outgoing.length>0&&<div className="goal-panel"><div className="panel-title"><span><RefreshCw size={15}/>waiting for them [{outgoing.length}]</span></div><ul className="people">{outgoing.map(id=><PersonRow key={id} c={c} id={id} detail={`${c.tag(id)} · request sent`}><button disabled={busy} aria-label={`Cancel request to ${name(id)}`} onClick={()=>act(()=>removeFriend(me,id))}>Cancel</button></PersonRow>)}</ul></div>}
  </section>
  <ConfirmDialog c={c}/>
 </div>;
}

export function GroupsPage({user,library,onAddPaper,onNewPaper,onLogin,onFriends,sharesVersion=0}){
 const c=useCircle(user);
 const {social,me,busy,act,profile,friends}=c;
 const [active,setActive]=useState(null),[loaded,setLoaded]=useState({group:null,rows:[]}),[sharesLoading,setSharesLoading]=useState(false);
 const [groupName,setGroupName]=useState(''),[viewing,setViewing]=useState(null),[picking,setPicking]=useState(false);
 const shareRequest=useRef(0);
 const group=social.groups.find(g=>g.id===active)||null;
 const membersOf=id=>social.members.filter(m=>m.group_id===id).map(m=>m.user_id);
 const members=group?membersOf(group.id):[];
 const owner=group?.owner_id===me;
 const rolesOf=id=>Object.fromEntries(social.members.filter(m=>m.group_id===id).map(m=>[m.user_id,m.role||(m.user_id===social.groups.find(g=>g.id===id)?.owner_id?'admin':'member')]));
 const roles=group?rolesOf(group.id):{};
 const admin=roles[me]==='admin';
 const addable=friends.filter(id=>!members.includes(id));
 useEffect(()=>{if(!active&&social.groups[0])setActive(social.groups[0].id);if(active&&!social.loading&&!social.groups.some(g=>g.id===active))setActive(social.groups[0]?.id||null);},[social.groups,social.loading,active]);
 const reloadShares=useCallback(async()=>{if(!active){setLoaded({group:null,rows:[]});return;}const request=++shareRequest.current;setSharesLoading(true);try{const rows=await loadShares(active);if(request===shareRequest.current)setLoaded({group:active,rows});}catch(e){if(request===shareRequest.current)c.setError(e.message);}finally{if(request===shareRequest.current)setSharesLoading(false);}},[active]);
 // Tiles are tied to the group they were loaded for, so another group's papers never show, even for a frame.
 const shares=loaded.group===active?loaded.rows:[];
 useEffect(()=>{reloadShares();},[reloadShares]);
 // A paper added (and shared) through the app's paper form: show it here.
 useEffect(()=>{if(sharesVersion)reloadShares();},[sharesVersion]);
 if(c.gate)return <Gate gate={c.gate} onLogin={onLogin}/>;
 const tiles=buildTiles(shares,me);
 const name=id=>displayName(profile(id));
 return <div className="groups-split">
  <aside className="group-list goal-panel" aria-label="Your groups">
   <div className="panel-title"><span><Users size={15}/>groups [{social.groups.length}]</span><button className="icon-button" aria-label="Refresh groups" onClick={()=>act(async()=>{await reloadShares();})}><RefreshCw size={15}/></button></div>
   <form className="inline-form" onSubmit={e=>{e.preventDefault();const n=groupName.trim();if(!n)return;act(async()=>{const id=await createGroup(n);setGroupName('');setActive(id);return `Created “${n}”. Add friends to it on the right.`;});}}>
    <input aria-label="New group name" placeholder="new group name" maxLength={60} value={groupName} onChange={e=>setGroupName(e.target.value)}/>
    <button className="primary" aria-label="Create group" disabled={busy||!groupName.trim()} type="submit"><Plus size={15}/></button>
   </form>
   {social.groups.length?<ul className="group-items" role="tablist" aria-orientation="vertical">{social.groups.map(g=>{const ids=membersOf(g.id);return <li key={g.id}><button role="tab" aria-selected={g.id===active} className={g.id===active?'group-item chosen':'group-item'} onClick={()=>setActive(g.id)}>
    <span className="group-item-name">{g.name}{g.owner_id===me&&<Crown size={12} aria-label="you own this group"/>}</span>
    <span className="group-item-meta"><span className="stacked">{ids.slice(0,4).map(id=><Avatar key={id} profile={profile(id)} size={22}/>)}</span><small>{ids.length} {ids.length===1?'member':'members'} · you're {roleLabel(me,g.owner_id,rolesOf(g.id))}</small></span>
   </button></li>;})}</ul>:<p className="muted small">No groups yet. Name one above to start.</p>}
  </aside>
  <section className="group-view">
   <Feedback c={c}/>
   {!group?<div className="empty"><Users/><h3>No group selected</h3><p>Create a group on the left, add friends to it, then share papers from your library with the “Share with a group” button on a paper.</p></div>:<>
    <div className="group-head goal-panel">
     <div className="group-head-top"><div><div className="eyebrow">{members.length} {members.length===1?'member':'members'} · {tiles.length} {tiles.length===1?'paper':'papers'} · up to {MAX_SHARERS} people per paper</div><h2>{group.name}</h2></div>
      {owner?<button className="danger" disabled={busy} onClick={()=>c.setConfirm({title:'Delete group?',body:`Delete “${group.name}” for everyone? Shared papers in it are removed; everyone's own libraries are untouched.`,label:'Delete group',run:()=>deleteGroup(group.id)})}><Trash2 size={15}/>Delete group</button>
       :<button disabled={busy} onClick={()=>c.setConfirm({title:'Leave group?',body:`Leave “${group.name}”? Papers you shared here are removed from it.`,label:'Leave group',run:()=>removeMember(group.id,me)})}><LogOut size={15}/>Leave group</button>}
     </div>
     <ul className="member-row" aria-label="Members">{[...members].sort((a,b)=>(b===group.owner_id)-(a===group.owner_id)||(roles[b]==='admin')-(roles[a]==='admin')).map(id=>{const may=memberActions({me,ownerId:group.owner_id,roles,target:id}),role=roleLabel(id,group.owner_id,roles);return <li key={id} className={`member-chip ${role}`}><Avatar profile={profile(id)} size={24}/><span>{id===me?'you':name(id)}</span>
      {role!=='member'&&<span className="role-badge" title={role==='owner'?'Owner: created the group; always an admin':'Admin: can add and remove people'}>{role==='owner'?<Crown size={11}/>:<ShieldCheck size={11}/>}{role}</span>}
      {may.promote&&<button className="icon-button" aria-label={`Make ${name(id)} an admin`} title="Make admin" disabled={busy} onClick={()=>act(async()=>{await setMemberRole(group.id,id,'admin');return `${name(id)} is now an admin of “${group.name}”.`;})}><ShieldPlus size={14}/></button>}
      {may.demote&&<button className="icon-button" aria-label={`Make ${name(id)} a member`} title="Remove admin rights" disabled={busy} onClick={()=>act(async()=>{await setMemberRole(group.id,id,'member');return `${name(id)} is now a member of “${group.name}”.`;})}><ShieldMinus size={14}/></button>}
      {may.remove&&<button className="icon-button" aria-label={`Remove ${name(id)} from group`} title="Remove from group" disabled={busy} onClick={()=>c.setConfirm({title:'Remove from group?',body:`Remove ${name(id)} from “${group.name}”? Papers they shared here are removed too.`,label:'Remove',run:()=>removeMember(group.id,id).then(reloadShares)})}><X size={13}/></button>}</li>;})}</ul>
     {!admin&&<p className="muted small">You're a member: you can share papers and leave. Admins add and remove people.</p>}
     {admin&&<div className="group-actions">{addable.length?<label className="add-member">Add a friend<select aria-label="Add a friend to this group" value="" disabled={busy} onChange={e=>{const id=e.target.value;if(id)act(async()=>{await addMember(group.id,id);return `${name(id)} joined “${group.name}”.`;});}}><option value="">choose…</option>{addable.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label>
      :<span className="muted small">{friends.length?'All your friends are in this group.':<>No friends to add yet. <button className="text-button link" onClick={onFriends}>Add friends</button></>}</span>}</div>}
    </div>
    <div className="section-heading"><h2>shared papers <span>[{tiles.length}]</span></h2>{sharesLoading&&<span className="subtle">loading…</span>}</div>
    {tiles.length?<div className="paper-grid shared-grid">{tiles.map(t=><SharedTile key={t.id} tile={t} me={me} profile={profile} library={library} busy={busy} onView={setViewing} onAdd={onAddPaper} onUnshare={v=>act(async()=>{await unshare(v.group_id,me,v.tile_id);await reloadShares();return 'Removed your copy from the group.';})} onTakeDown={admin?v=>c.setConfirm({title:'Take down this version?',body:`Remove ${name(v.user_id)}'s version of “${v.paper?.title}” from “${group.name}”? Their own library is not affected.`,label:'Take down',run:()=>unshare(v.group_id,v.user_id,v.tile_id).then(reloadShares)}):null}/>)}</div>
     :!sharesLoading&&<div className="empty"><BookOpen/><h3>Nothing shared yet</h3><p>Open a paper in your library and choose “Share with a group”.</p></div>}
   </>}
  </section>
  {group&&<button className="fab" aria-label={`Add papers to ${group.name}`} title="Add papers to this group" onClick={()=>setPicking(true)}><Plus size={26}/></button>}
  {picking&&group&&<AddPapersDialog group={group} library={library} shares={shares} me={me} onChanged={reloadShares} onNew={()=>{setPicking(false);onNewPaper(group.id);}} onClose={()=>setPicking(false)}/>}
  {viewing&&<VersionModal version={viewing} profile={profile(viewing.user_id)} mine={viewing.user_id===me} onClose={()=>setViewing(null)}/>}
  <ConfirmDialog c={c}/>
 </div>;
}

/** Share papers from my library into one group, or add a new paper and share it. */
function AddPapersDialog({group,library,shares,me,onChanged,onNew,onClose}){
 const [query,setQuery]=useState(''),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const mine=new Map(shares.filter(s=>s.user_id===me).map(s=>[s.paper_id,s]));
 const q=query.trim().toLowerCase();
 const papers=library.filter(p=>!p.sample&&(!q||[p.title,p.authors,p.venue,...(p.groups||[])].join(' ').toLowerCase().includes(q)))
  .sort((a,b)=>mine.has(String(b.id))-mine.has(String(a.id))||String(b.addedAt).localeCompare(String(a.addedAt)));
 async function toggle(p){const row=mine.get(String(p.id));setBusyId(p.id);setError('');try{if(row)await unshare(group.id,me,row.tile_id);else await sharePaper(group.id,p);await onChanged();}catch(e){setError(e.message);}finally{setBusyId('');}}
 return <Modal title={`Add papers to ${group.name}`} wide onClose={onClose}><div className="modal-body">
  <div className="picker-top"><label className="search"><Search size={16}/><input aria-label="Search your library" placeholder="search your library…" value={query} onChange={e=>setQuery(e.target.value)} autoFocus/></label><button className="primary" onClick={onNew}><FilePlus size={15}/>New paper</button></div>
  <p className="muted small">Shares the title, links, status, takeaway, and summary sections. Your notes, ratings, and PDFs stay private.</p>
  {error&&<div className="alert error" role="alert">{error}</div>}
  {papers.length?<ul className="share-list">{papers.map(p=>{const row=mine.get(String(p.id)),ok=shareKeys(p).length>0;return <li key={p.id}><span><strong>{p.title||'Untitled'}</strong><small>{[p.venue,p.year,p.status].filter(Boolean).join(' · ')}{!ok&&' · add a DOI, arXiv link, or longer title to share'}</small></span>
   <button className={row?'':'primary'} disabled={!!busyId||!ok} aria-label={`${row?'Unshare':'Share'} ${p.title}`} onClick={()=>toggle(p)}>{busyId===p.id?'Saving…':row?<><Check size={14}/>Shared</>:<><Share2 size={14}/>Share</>}</button></li>;})}</ul>
  :<p className="muted">{library.some(p=>!p.sample)?'No papers match.':'Your library has no papers yet.'} Use “New paper” to add one and share it here.</p>}
  <div className="modal-actions"><button onClick={onClose}>Done</button></div>
 </div></Modal>;
}

/** One paper in a group. Each circle is one person's version; pick a circle to read theirs. */
function SharedTile({tile,me,profile,library,busy,onView,onAdd,onUnshare,onTakeDown}){
 const [pick,setPick]=useState(tile.versions[0].user_id);
 const v=tile.versions.find(x=>x.user_id===pick)||tile.versions[0],p=v.paper||{};
 const owned=inLibrary(v.paper_keys||[],library);
 return <article className="paper-card shared-tile" aria-label={p.title}>
  <div className="sharer-head"><div className="sharer-strip" role="tablist" aria-label={`People who shared ${p.title}`}>{tile.versions.map(x=><button key={x.user_id} role="tab" aria-selected={x.user_id===v.user_id} aria-label={`${x.user_id===me?'Your':`${displayName(profile(x.user_id))}'s`} version`} className={x.user_id===v.user_id?'sharer active':'sharer'} onClick={()=>setPick(x.user_id)}><Avatar profile={profile(x.user_id)} id={x.user_id} size={32}/></button>)}</div><span className="sharer-count" title={`Up to ${MAX_SHARERS} people can share one paper`}>{tile.versions.length}/{MAX_SHARERS} {tile.versions.length===1?'version':'versions'}</span></div>
  <div className="paper-meta">{p.venue||'RESEARCH PAPER'}{p.year&&<> <span>·</span> {p.year}</>}</div>
  <h3>{p.title}</h3>
  <p className="shared-by">{v.user_id===me?'your version':`${displayName(profile(v.user_id))}'s version`} · {p.status||'To read'} · {when(v.shared_at)}</p>
  <p className="shared-takeaway">{p.takeaway||<span className="muted">No takeaway in this version.</span>}</p>
  <div className="shared-actions"><button onClick={()=>onView(v)}>Read version</button>{owned?<span className="in-library"><Check size={13}/>in your library</span>:<button disabled={busy} onClick={()=>onAdd(p)}><Plus size={14}/>Add to my library</button>}{v.user_id===me&&<button className="danger" disabled={busy} onClick={()=>onUnshare(v)}>Unshare</button>}{v.user_id!==me&&onTakeDown&&<button className="danger" disabled={busy} title="Admins can remove versions from the group" onClick={()=>onTakeDown(v)}>Take down</button>}</div>
 </article>;
}

function VersionModal({version,profile,mine,onClose}){
 const p=version.paper||{};
 return <Modal title={mine?'Your shared version':`${displayName(profile)}'s version`} wide onClose={onClose}><div className="modal-body detail">
  <div className="version-by"><Avatar profile={profile} id={version.user_id} size={36}/><span><strong>{mine?'You':displayName(profile)}</strong><small>shared {when(version.shared_at)} · {p.status||'To read'}</small></span></div>
  <div className="paper-meta">{p.venue} · {p.year}</div><h2>{p.title}</h2><p>{shortAuthors(p.authors||'')}</p>
  {p.topics?.length>0&&<div className="tags">{p.topics.map(t=><span key={t} className="tag blue">{t}</span>)}</div>}
  {safeUrl(p.url)&&<div className="detail-actions"><a className="button" href={safeUrl(p.url)} target="_blank" rel="noreferrer">Original paper <ArrowUpRight size={15}/></a></div>}
  <div className="takeaway-box"><span>// takeaway</span><p>{p.takeaway||'No takeaway in this version.'}</p></div>
  <div className="summary-grid">{[['methods','Methods'],['findings','Key findings'],['limitations','Limitations'],['nextSteps','Where this leads']].map(([key,label])=><section key={key}><h3>{label}</h3><Points text={p[key]}/></section>)}</div>
  {p.abstract&&<section className="paper-abstract"><h3>Abstract</h3><p className="preserve">{p.abstract}</p></section>}
  <p className="muted small">Personal reading notes, ratings, and PDFs are never shared.</p>
 </div></Modal>;
}

/** Pick which groups a library paper is shared with. */
export function ShareDialog({paper,user,onClose}){
 const [social,refresh]=useSocial(user);
 const [shared,setShared]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const loadStatus=useCallback(async()=>{try{setShared(await sharesOf(paper));}catch(e){setError(e.message);}},[paper]);
 useEffect(()=>{loadStatus();},[loadStatus]);
 const shareable=shareKeys(paper).length>0;
 async function toggle(g,mine){setBusy(g.id);setError('');try{if(mine)await unshare(g.id,user.id,mine.tile_id);else await sharePaper(g.id,paper);await Promise.all([loadStatus(),refresh()]);}catch(e){setError(e.message);}finally{setBusy('');}}
 return <Modal title="Share with a group" onClose={onClose}><div className="modal-body">
  <p className="muted">Shares the title, links, status, takeaway, and summary sections of “{paper.title}”. Your reading notes, ratings, and PDF stay private. Edits you make later update the shared copy.</p>
  {error&&<div className="alert error" role="alert">{error}</div>}
  {!shareable?<p>Add a DOI, arXiv link, or a longer title so friends' copies of this paper can be matched.</p>
  :social.loading||!shared?<p className="muted">Loading your groups…</p>
  :social.error?<p>{social.error}</p>
  :!social.groups.length?<p>You are not in any groups yet. Create one on the Groups page.</p>
  :<ul className="share-list">{social.groups.map(g=>{const rows=shared.filter(r=>r.group_id===g.id),mine=rows.find(r=>r.user_id===user.id),count=new Set(rows.map(r=>r.user_id)).size,full=!mine&&count>=MAX_SHARERS;return <li key={g.id}><span><strong>{g.name}</strong><small>{count?`${count}/${MAX_SHARERS} people shared this paper`:'not shared here yet'}</small></span><button className={mine?'':'primary'} disabled={!!busy||full} aria-label={`${mine?'Unshare from':'Share to'} ${g.name}`} onClick={()=>toggle(g,mine)}>{busy===g.id?'Saving…':mine?<><Check size={14}/>Shared</>:full?'Full':<><Share2 size={14}/>Share</>}</button></li>;})}</ul>}
  <div className="modal-actions"><button onClick={onClose}>Done</button></div>
 </div></Modal>;
}
