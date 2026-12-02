import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Users, UserPlus, Check, X, Plus, Trash2, LogOut, Share2, ArrowUpRight, RefreshCw, BookOpen, Crown} from 'lucide-react';
import {Modal, Points} from './ui';
import {safeUrl, shortAuthors} from './research';
import {loadSocial, requestFriend, respondFriend, removeFriend, createGroup, deleteGroup, addMember, removeMember, loadShares, sharesOf, sharePaper, unshare, GROUPS_SETUP} from './social';
import {MAX_SHARERS, buildTiles, inLibrary, friendLists, displayName, initials, avatarColor, avatarUrl, shareKeys} from './social-core';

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

export function GroupsPage({user,library,onAddPaper,onLogin}){
 const [social,refresh]=useSocial(user);
 const [active,setActive]=useState(null),[shares,setShares]=useState([]),[sharesLoading,setSharesLoading]=useState(false);
 const [email,setEmail]=useState(''),[groupName,setGroupName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [viewing,setViewing]=useState(null),[confirm,setConfirm]=useState(null);
 const shareRequest=useRef(0);
 const me=user?.id;
 const profile=id=>social.profiles.find(p=>p.id===id)||(id===me?{id,email:user.email}:{id});
 const {friends,incoming,outgoing}=friendLists(social.friendships,me);
 const group=social.groups.find(g=>g.id===active)||null;
 const members=group?social.members.filter(m=>m.group_id===group.id).map(m=>m.user_id):[];
 const owner=group?.owner_id===me;
 const addable=friends.filter(id=>!members.includes(id));
 useEffect(()=>{if(!active&&social.groups[0])setActive(social.groups[0].id);if(active&&!social.loading&&!social.groups.some(g=>g.id===active))setActive(social.groups[0]?.id||null);},[social.groups,social.loading,active]);
 const reloadShares=useCallback(async()=>{if(!active){setShares([]);return;}const request=++shareRequest.current;setSharesLoading(true);try{const rows=await loadShares(active);if(request===shareRequest.current)setShares(rows);}catch(e){if(request===shareRequest.current)setError(e.message);}finally{if(request===shareRequest.current)setSharesLoading(false);}},[active]);
 // Switching groups clears the old group's tiles straight away.
 useEffect(()=>{setShares([]);reloadShares();},[reloadShares]);
 async function act(fn,done){setBusy(true);setError('');setNotice('');try{const message=await fn();await refresh();if(message)setNotice(message);done?.();}catch(e){setError(e.message||'Something went wrong.');}finally{setBusy(false);}}

 if(!user)return <div className="empty groups-empty"><Users/><h3>Sign in to read with friends</h3><p>Groups need an account: add friends by email, make a group, and share paper summaries with it.</p><button className="primary" onClick={onLogin}>Log in</button></div>;
 if(social.loading)return <div className="empty"><Users/><h3>Loading friends and groups…</h3></div>;
 if(social.error===GROUPS_SETUP)return <div className="empty groups-empty"><Users/><h3>Groups are not set up yet</h3><p>Run <code>supabase/groups.sql</code> once in your Supabase SQL editor, then reload.</p></div>;

 const tiles=buildTiles(shares,me);
 return <div className="groups-layout">
  <aside className="friends-panel goal-panel">
   <div className="panel-title"><span><UserPlus size={15}/>friends</span><button className="icon-button" aria-label="Refresh friends and groups" onClick={()=>act(async()=>{await reloadShares();})}><RefreshCw size={15}/></button></div>
   <form className="inline-form" onSubmit={e=>{e.preventDefault();if(!email.trim())return;act(async()=>{const status=await requestFriend(email.trim());setEmail('');return status==='accepted'?'You are now friends.':status==='pending'?'Friend request sent. They will see it on their Groups page.':'You are already friends.';});}}>
    <input type="email" aria-label="Friend's email" placeholder="friend@university.edu" value={email} onChange={e=>setEmail(e.target.value)} required/>
    <button className="primary" disabled={busy} type="submit">Add</button>
   </form>
   <p className="muted small">They need to have signed in to Papertrail once.</p>
   {incoming.length>0&&<><div className="tiles-label">requests for you</div><ul className="people">{incoming.map(id=><li key={id}><Avatar profile={profile(id)}/><span><strong>{displayName(profile(id))}</strong><small>{profile(id).email}</small></span><button className="icon-button" aria-label={`Accept ${displayName(profile(id))}`} disabled={busy} onClick={()=>act(async()=>{await respondFriend(id,true);return `You and ${displayName(profile(id))} are now friends.`;})}><Check size={16}/></button><button className="icon-button" aria-label={`Decline ${displayName(profile(id))}`} disabled={busy} onClick={()=>act(()=>respondFriend(id,false))}><X size={16}/></button></li>)}</ul></>}
   <div className="tiles-label">friends [{friends.length}]</div>
   {friends.length?<ul className="people">{friends.map(id=><li key={id}><Avatar profile={profile(id)}/><span><strong>{displayName(profile(id))}</strong><small>{profile(id).email}</small></span><button className="icon-button" aria-label={`Remove friend ${displayName(profile(id))}`} disabled={busy} onClick={()=>setConfirm({title:'Remove friend?',body:`Remove ${displayName(profile(id))} from your friends? They stay in groups they already joined.`,label:'Remove friend',run:()=>removeFriend(me,id)})}><X size={16}/></button></li>)}</ul>:<p className="muted">No friends yet. Add someone by email.</p>}
   {outgoing.length>0&&<><div className="tiles-label">waiting for them</div><ul className="people">{outgoing.map(id=><li key={id}><Avatar profile={profile(id)}/><span><strong>{displayName(profile(id))}</strong><small>request sent</small></span><button className="icon-button" aria-label={`Cancel request to ${displayName(profile(id))}`} disabled={busy} onClick={()=>act(()=>removeFriend(me,id))}><X size={16}/></button></li>)}</ul></>}
  </aside>
  <section className="groups-main">
   {error&&<div className="alert error" role="alert">{error}<button aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}
   {notice&&<div className="alert" role="status">{notice}<button aria-label="Dismiss message" onClick={()=>setNotice('')}><X size={16}/></button></div>}
   <div className="group-tabs" role="tablist" aria-label="Your groups">
    {social.groups.map(g=><button key={g.id} role="tab" aria-selected={g.id===active} className={g.id===active?'chosen':''} onClick={()=>setActive(g.id)}><Users size={14}/>{g.name}<small>{social.members.filter(m=>m.group_id===g.id).length}</small></button>)}
    <form className="inline-form new-group" onSubmit={e=>{e.preventDefault();const name=groupName.trim();if(!name)return;act(async()=>{const id=await createGroup(name);setGroupName('');setActive(id);return `Created “${name}”. Add friends to it below.`;});}}>
     <input aria-label="New group name" placeholder="new group name" maxLength={60} value={groupName} onChange={e=>setGroupName(e.target.value)}/>
     <button disabled={busy||!groupName.trim()} type="submit"><Plus size={15}/>Create group</button>
    </form>
   </div>
   {!group?<div className="empty"><Users/><h3>No groups yet</h3><p>Create a group, add friends to it, then share papers from your library with the “Share with a group” button on a paper.</p></div>:<>
    <div className="group-head goal-panel">
     <div><div className="eyebrow">{members.length} {members.length===1?'member':'members'} · {tiles.length} {tiles.length===1?'paper':'papers'} · up to {MAX_SHARERS} people per paper</div><h2>{group.name}</h2></div>
     <ul className="member-row" aria-label="Members">{members.map(id=><li key={id} className="member-chip"><Avatar profile={profile(id)} size={24}/><span>{id===me?'you':displayName(profile(id))}</span>{id===group.owner_id&&<Crown size={12} aria-label="owner"/>}{owner&&id!==me&&<button className="icon-button" aria-label={`Remove ${displayName(profile(id))} from group`} disabled={busy} onClick={()=>setConfirm({title:'Remove from group?',body:`Remove ${displayName(profile(id))} from “${group.name}”? Papers they shared here are removed too.`,label:'Remove',run:()=>removeMember(group.id,id).then(reloadShares)})}><X size={13}/></button>}</li>)}</ul>
     <div className="group-actions">
      {owner&&(addable.length?<label className="add-member">Add a friend<select aria-label="Add a friend to this group" value="" disabled={busy} onChange={e=>{const id=e.target.value;if(id)act(async()=>{await addMember(group.id,id);return `${displayName(profile(id))} joined “${group.name}”.`;});}}><option value="">choose…</option>{addable.map(id=><option key={id} value={id}>{displayName(profile(id))}</option>)}</select></label>:<span className="muted small">{friends.length?'All your friends are in this group.':'Add friends first, then add them here.'}</span>)}
      {owner?<button className="danger" disabled={busy} onClick={()=>setConfirm({title:'Delete group?',body:`Delete “${group.name}” for everyone? Shared papers in it are removed; everyone's own libraries are untouched.`,label:'Delete group',run:()=>deleteGroup(group.id)})}><Trash2 size={15}/>Delete group</button>
       :<button disabled={busy} onClick={()=>setConfirm({title:'Leave group?',body:`Leave “${group.name}”? Papers you shared here are removed from it.`,label:'Leave group',run:()=>removeMember(group.id,me)})}><LogOut size={15}/>Leave group</button>}
     </div>
    </div>
    <div className="section-heading"><h2>shared papers <span>[{tiles.length}]</span></h2>{sharesLoading&&<span className="subtle">loading…</span>}</div>
    {tiles.length?<div className="paper-grid shared-grid">{tiles.map(t=><SharedTile key={t.id} tile={t} me={me} profile={profile} library={library} busy={busy} onView={setViewing} onAdd={onAddPaper} onUnshare={v=>act(async()=>{await unshare(v.group_id,me,v.tile_id);await reloadShares();return 'Removed your copy from the group.';})}/>)}</div>
     :!sharesLoading&&<div className="empty"><BookOpen/><h3>Nothing shared yet</h3><p>Open a paper in your library and choose “Share with a group”.</p></div>}
   </>}
  </section>
  {viewing&&<VersionModal version={viewing} profile={profile(viewing.user_id)} mine={viewing.user_id===me} onClose={()=>setViewing(null)}/>}
  {confirm&&<Modal title={confirm.title} onClose={()=>setConfirm(null)}><div className="modal-body"><p>{confirm.body}</p><div className="modal-actions"><button onClick={()=>setConfirm(null)}>Cancel</button><button className="danger" disabled={busy} onClick={()=>{const c=confirm;setConfirm(null);act(()=>c.run());}}>{confirm.label}</button></div></div></Modal>}
 </div>;
}

/** One paper in a group. Each circle is one person's version; pick a circle to read theirs. */
function SharedTile({tile,me,profile,library,busy,onView,onAdd,onUnshare}){
 const [pick,setPick]=useState(tile.versions[0].user_id);
 const v=tile.versions.find(x=>x.user_id===pick)||tile.versions[0],p=v.paper||{};
 const owned=inLibrary(v.paper_keys||[],library);
 return <article className="paper-card shared-tile" aria-label={p.title}>
  <div className="sharer-head"><div className="sharer-strip" role="tablist" aria-label={`People who shared ${p.title}`}>{tile.versions.map(x=><button key={x.user_id} role="tab" aria-selected={x.user_id===v.user_id} aria-label={`${x.user_id===me?'Your':`${displayName(profile(x.user_id))}'s`} version`} className={x.user_id===v.user_id?'sharer active':'sharer'} onClick={()=>setPick(x.user_id)}><Avatar profile={profile(x.user_id)} id={x.user_id} size={32}/></button>)}</div><span className="sharer-count" title={`Up to ${MAX_SHARERS} people can share one paper`}>{tile.versions.length}/{MAX_SHARERS}</span></div>
  <div className="paper-meta">{p.venue||'RESEARCH PAPER'}{p.year&&<> <span>·</span> {p.year}</>}</div>
  <h3>{p.title}</h3>
  <p className="shared-by">{v.user_id===me?'your version':`${displayName(profile(v.user_id))}'s version`} · {p.status||'To read'} · {when(v.shared_at)}</p>
  <p className="shared-takeaway">{p.takeaway||<span className="muted">No takeaway in this version.</span>}</p>
  <div className="shared-actions"><button onClick={()=>onView(v)}>Read version</button>{owned?<span className="in-library"><Check size={13}/>in your library</span>:<button disabled={busy} onClick={()=>onAdd(p)}><Plus size={14}/>Add to my library</button>}{v.user_id===me&&<button className="danger" disabled={busy} onClick={()=>onUnshare(v)}>Unshare</button>}</div>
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
