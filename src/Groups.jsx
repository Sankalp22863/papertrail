import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Users, UserPlus, Check, X, Plus, Trash2, LogOut, Share2, ArrowUpRight, RefreshCw, BookOpen, Clock, Crown, Info, Mail, Search, FilePlus, FileText, NotebookPen, Star, ShieldCheck, ShieldPlus, ShieldMinus, Sparkles, Shuffle, Lock, Flame, CalendarHeart} from 'lucide-react';
import {Modal, Points, RenameField, usePage, ShowMore} from './ui';
import {MeetingSummary, MeetingEditor} from './Meeting';
import {nextMeeting, describeMeeting} from './meeting-core';
import {suggestLike, tileDocs, percent} from './similarity';
import {paperMatches} from './projects-core';
import {Layers, ArrowLeft} from 'lucide-react';
import {pdfUrl} from './storage';
import {PaperPicker} from './PaperPicker';
import {inviteEmail, inviteWhat} from '../supabase/functions/_shared/invite-email.js';
import {safeUrl, shortAuthors} from './research';
import {loadSocial, renameGroup, setGroupMeeting, setMemberRole, setHandle, syncProfile, requestFriend, respondFriend, removeFriend, cancelRequest, createInvite, cancelInvite, listInvites, emailInvite, inviteLink, createGroup, deleteGroup, addMember, removeMember, loadShares, sharesOf, sharePaper, unshare, friendProfile, setStatsHidden, searchPeople, GROUPS_SETUP} from './social';
import {DECK_THRESHOLD, DECKS_ONLY_THRESHOLD, groupView, decksByPerson, versionSearchable, MAX_SHARERS, SHARE_ALL, includeOf, sharablePdf, groupRatings, memberActions, roleLabel, buildTiles, inLibrary, friendLists, handleProblem, cleanHandle, displayName, initials, avatarColor, avatarUrl, shareKeys, friendshipAge, readerTitle, readingStreak, topicsInCommon, funFacts, localDate} from './social-core';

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
 if(c.confirm.blocked)return <Modal title={c.confirm.title} onClose={()=>c.setConfirm(null)}><div className="modal-body"><div className="alert error" role="alert">{c.confirm.body}</div><div className="modal-actions"><button className="primary" onClick={()=>c.setConfirm(null)}>OK</button></div></div></Modal>;
 return <Modal title={c.confirm.title} onClose={()=>c.setConfirm(null)}><div className="modal-body"><p>{c.confirm.body}</p><div className="modal-actions"><button onClick={()=>c.setConfirm(null)}>Cancel</button><button className="danger" disabled={c.busy} onClick={()=>{const x=c.confirm;c.setConfirm(null);c.act(()=>x.run());}}>{c.confirm.label}</button></div></div></Modal>;
}
function PersonRow({c,id,detail,onOpen,children}){
 const p=c.profile(id);
 const body=<><Avatar profile={p}/><span><strong>{displayName(p)}</strong><small>{detail??c.tag(id)}</small></span></>;
 return <li>{onOpen?<button className="person-open" aria-label={`View ${displayName(p)}'s profile`} title="View profile" onClick={onOpen}>{body}</button>:body}{children}</li>;
}

/** Find people by user ID or name as you type, and send requests from the results (like GitHub's user search). */
function PeopleSearch({c,onOpen}){
 const [query,setQuery]=useState(''),[results,setResults]=useState([]),[state,setState]=useState('idle');
 const seq=useRef(0);
 const q=query.trim().replace(/^@+/,'');
 const looksLikeEmail=/\S+@\S+\.\S+/.test(query.trim());
 useEffect(()=>{
  const n=++seq.current;
  if(q.length<2||q.includes('@')){setResults([]);setState('idle');return;}
  setState('searching');
  const t=setTimeout(()=>searchPeople(q).then(r=>{if(n===seq.current){setResults(r);setState('done');}}).catch(e=>{if(n===seq.current){setResults([]);setState(e.message===GROUPS_SETUP?'setup':'error');}}),250);
  return ()=>clearTimeout(t);
 },[q]);
 const add=(target,label)=>c.act(async()=>{const status=await requestFriend(target);if(looksLikeEmail)setQuery('');return status==='accepted'?`You and ${label} are now friends.`:status==='pending'?`Friend request sent to ${label}. They will see it on their Friends page.`:`You and ${label} are already friends.`;});
 // Follow the Friends lists (refreshed after every action), so cancelling or unfriending shows Add again.
 const relation=r=>c.friends.includes(r.id)?'friend':c.outgoing.includes(r.id)?'sent':c.incoming.includes(r.id)?'received':null;
 return <div className="people-search">
  <form className="inline-form" onSubmit={e=>{e.preventDefault();if(looksLikeEmail)add(query.trim(),query.trim());else if(results[0]&&!results[0].relation&&cleanHandle(q)===results[0].handle)add(results[0].handle,displayName(results[0]));}}>
   <label className="search"><Search size={15}/><input aria-label="Search people by user ID, name, or email" placeholder="@user_id, name, or email" value={query} onChange={e=>setQuery(e.target.value)} autoCapitalize="none" spellCheck={false} autoComplete="off"/></label>
   {looksLikeEmail&&<button className="primary" disabled={c.busy} type="submit">Add</button>}
  </form>
  {q.length>=2&&!q.includes('@')&&<div className="people-results" aria-live="polite">
   {state==='searching'&&!results.length&&<p className="muted small">Searching…</p>}
   {state==='setup'&&<p className="muted small">Search needs the latest <code>supabase/groups.sql</code>. Run it again in the Supabase SQL editor. Meanwhile, exact user IDs still work.</p>}
   {state==='error'&&<p className="muted small">Search isn't available right now. You can still send a request to an exact user ID.</p>}
   {(state==='setup'||state==='error')&&!handleProblem(q)&&<button className="primary" disabled={c.busy} onClick={()=>add(cleanHandle(q),`@${cleanHandle(q)}`)}><UserPlus size={14}/>Send request to @{cleanHandle(q)}</button>}
   {state==='done'&&!results.length&&<p className="muted small">Nobody matches “{q}”. They may not have signed in yet: invite them by email below.</p>}
   {results.length>0&&<ul className="people picker-people">{results.map(r=>{const rel=relation(r),label=displayName(r);return <li key={r.id}>
    {rel==='friend'?<button className="person-open" aria-label={`View ${label}'s profile`} onClick={()=>onOpen(r.id)}><Avatar profile={r}/><span><strong>{label}</strong><small>@{r.handle}</small></span></button>
     :<><Avatar profile={r}/><span><strong>{label}</strong><small>@{r.handle}</small></span></>}
    {rel==='friend'?<span className="in-library"><Check size={13}/>Friends</span>
     :rel==='sent'?<span className="in-library">Requested</span>
     :rel==='received'?<button className="primary" disabled={c.busy} aria-label={`Accept ${label}`} onClick={()=>c.act(async()=>{await respondFriend(r.id,true);return `You and ${label} are now friends.`;})}><Check size={14}/>Accept</button>
     :<button className="primary" disabled={c.busy} aria-label={`Add ${label}`} onClick={()=>add(r.handle,label)}><UserPlus size={14}/>Add</button>}
   </li>;})}</ul>}
  </div>}
 </div>;
}

/** A friend's (or my own) reading profile: counts, topics, friendship age, and a fun fact. */
function FriendProfile({c,id,library=[],onClose}){
 const [stats,setStats]=useState(null),[error,setError]=useState(''),[fact,setFact]=useState(0);
 useEffect(()=>{let alive=true;friendProfile(id).then(s=>{if(alive)setStats(s||{});}).catch(e=>{if(alive)setError(e.message===GROUPS_SETUP?'Friend profiles need the latest supabase/groups.sql. Run it again in the Supabase SQL editor.':e.message||'Could not load this profile.');});return ()=>{alive=false;};},[id]);
 const p=c.profile(id),mine=id===c.me,name=mine?'You':displayName(p),first=name.split(' ')[0];
 const now=new Date(),month=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
 const common=stats&&!mine?topicsInCommon(stats.topics,library):null;
 const facts=stats&&!stats.hidden?funFacts(stats,{now,common,name:first}):[];
 const groups=c.social.groups.filter(g=>c.social.members.some(m=>m.group_id===g.id&&m.user_id===id)&&c.social.members.some(m=>m.group_id===g.id&&m.user_id===c.me));
 const streak=stats?readingStreak(stats.read_months,now):0;
 const long=iso=>iso?localDate(iso).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'';
 const max=Math.max(1,...(stats?.topics||[]).map(t=>t.papers));
 return <Modal title={mine?'Your profile, as friends see it':`${displayName(p)}'s profile`} onClose={onClose}><div className="modal-body friend-profile">
  <div className="account-head"><Avatar profile={p} id={id} size={64}/><div><strong>{displayName(p)}</strong><span>{p.handle?`@${p.handle}`:''}</span>{stats&&!stats.hidden&&<span className="reader-title"><Sparkles size={12}/>{readerTitle(stats.read)}</span>}</div></div>
  {!mine&&stats?.since&&<p className="friend-since"><CalendarHeart size={15}/>{friendshipAge(stats.since,now)==='today'?<b>New friends</b>:<>Friends for <b>{friendshipAge(stats.since,now)}</b></>}<span className="muted"> · since {long(stats.since)}</span></p>}
  {error&&<div className="alert error" role="alert">{error}</div>}
  {!stats&&!error&&<p className="muted">Loading profile…</p>}
  {stats?.hidden&&<div className="empty small-empty"><Lock/><p>{mine?'Your reading stats are hidden from friends.':`${first} keeps their reading stats private.`}</p></div>}
  {stats&&!stats.hidden&&<>
   <ul className="account-stats" aria-label="Reading stats">{[['papers',stats.papers],['read',stats.read],['reading',stats.reading],['to read',stats.to_read],['this month',stats.read_months?.[month]||0]].map(([label,value])=><li key={label}><strong>{value??0}</strong><span>{label}</span></li>)}</ul>
   <p className="friend-lines">{streak>0&&<span><Flame size={14}/>{streak}-month streak</span>}{stats.last_read&&<span>last finished {long(stats.last_read)}</span>}{stats.first_added&&<span>reading since {long(stats.first_added)}</span>}</p>
   {stats.topics?.length>0&&<section><h3>Top topics</h3><ul className="topic-bars">{stats.topics.map(t=>{const shared=common?.includes(t.name);return <li key={t.name} className={shared?'shared':''}><span className="topic-name" title={shared?'Also in your library':undefined}>{t.name}{shared&&<Check size={12} aria-label="also in your library"/>}</span><span className="topic-bar"><i style={{width:`${Math.round(t.papers/max*100)}%`}}/><b style={{width:`${Math.round(t.read/max*100)}%`}}/></span><small>{t.read}/{t.papers} read</small></li>;})}</ul>
    {common&&<p className="muted small">{common.length?`In common with you: ${common.join(', ')}.`:'No top topics in common with your library yet.'}</p>}</section>}
   {facts.length>0&&<div className="fun-fact"><span>// fun fact</span><p>{facts[fact%facts.length]}</p>{facts.length>1&&<button className="text-button" onClick={()=>setFact(f=>f+1)}><Shuffle size={13}/>Another one</button>}</div>}
  </>}
  {!mine&&groups.length>0&&<p className="muted small">Groups together: {groups.map(g=>g.name).join(', ')}.</p>}
  <p className="muted small">{mine?'Friends see these numbers and your top topics, never your paper titles, notes, or PDFs.':'Only counts and topics are shown. Titles, notes, and PDFs stay private.'}</p>
  <div className="modal-actions"><button onClick={onClose}>Done</button></div>
 </div></Modal>;
}

/** Whether friends can see my reading stats. */
function StatsToggle({me,onPreview}){
 const [hidden,setHidden]=useState(null),[saving,setSaving]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let alive=true;friendProfile(me).then(s=>{if(alive)setHidden(!!s?.hidden);}).catch(()=>{if(alive)setHidden(undefined);});return ()=>{alive=false;};},[me]);
 if(hidden===undefined)return null; // not set up yet
 return <div className="stats-toggle">
  <label><input type="checkbox" checked={hidden===false} disabled={hidden===null||saving} onChange={async e=>{const hide=!e.target.checked;setHidden(hide);setSaving(true);setError('');try{await setStatsHidden(hide);}catch(err){setHidden(!hide);setError(err.message);}finally{setSaving(false);}}}/>Show my reading stats to friends</label>
  <button className="text-button" onClick={onPreview}>Preview my profile</button>
  {error&&<p className="muted small">{error}</p>}
 </div>;
}

export function FriendsPage({user,library=[],onLogin,requestsVersion=0,onIncoming,onHandle}){
 const c=useCircle(user);
 // A new request noticed elsewhere in the app reloads this page; the badge follows what is shown here.
 useEffect(()=>{if(requestsVersion)c.refresh();},[requestsVersion]);
 useEffect(()=>{if(!c.gate)onIncoming?.(c.incoming.length);},[c.incoming.length,c.gate]);
 const [editingId,setEditingId]=useState(null),[copied,setCopied]=useState(false),[inviting,setInviting]=useState(false),[viewing,setViewing]=useState(null);
 const {social,me,busy,act,refresh,friends,incoming,outgoing}=c;
 const myId=social.profiles.find(p=>p.id===me)?.handle;
 useEffect(()=>{if(myId)onHandle?.(myId);},[myId]);
 // A brand-new account may not have its profile (and user ID) yet: create it once, then reload.
 const askedProfile=useRef(false);
 useEffect(()=>{if(user&&!social.loading&&!social.error&&!myId&&!askedProfile.current){askedProfile.current=true;syncProfile().then(refresh).catch(()=>{});}},[user,social.loading,social.error,myId,refresh]);
 if(c.gate)return <Gate gate={c.gate} onLogin={onLogin}/>;
 const name=id=>displayName(c.profile(id));
 // Friends who share a group with me can't be removed until one of us leaves it (also enforced in the database).
 const sharedGroup=id=>social.groups.find(g=>social.members.some(m=>m.group_id===g.id&&m.user_id===id)&&social.members.some(m=>m.group_id===g.id&&m.user_id===me));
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
    <StatsToggle me={me} onPreview={()=>setViewing(me)}/>
   </div>
   <span className="tiles-label">find people</span>
   <PeopleSearch c={c} onOpen={setViewing}/>
   <p className="muted small">Type 2+ letters of a user ID or name, or a full email address. People appear once they've signed in.</p>
   <div className="invite-cta"><span className="muted small">Not on papertrail yet?</span><button disabled={busy} onClick={()=>setInviting(true)}><Mail size={14}/>Invite by email</button></div>
  </aside>
  {inviting&&<InviteDialog kind="friend" inviterName={displayName(c.profile(me))} onClose={()=>{setInviting(false);refresh();}}/>}
  {viewing&&<FriendProfile c={c} id={viewing} library={library} onClose={()=>setViewing(null)}/>}
  <section className="friends-main">
   <Feedback c={c}/>
   {incoming.length>0&&<div className="goal-panel"><div className="panel-title"><span><UserPlus size={15}/>requests for you [{incoming.length}]</span></div><ul className="people">{incoming.map(id=><PersonRow key={id} c={c} id={id}><button className="primary" disabled={busy} aria-label={`Accept ${name(id)}`} onClick={()=>act(async()=>{await respondFriend(id,true);return `You and ${name(id)} are now friends.`;})}><Check size={14}/>Accept</button><button disabled={busy} aria-label={`Decline ${name(id)}`} onClick={()=>act(()=>respondFriend(id,false))}>Decline</button></PersonRow>)}</ul></div>}
   <div className="goal-panel"><div className="panel-title"><span><Users size={15}/>friends [{friends.length}]</span></div>
    {friends.length?<ul className="people">{friends.map(id=><PersonRow key={id} c={c} id={id} onOpen={()=>setViewing(id)}><button className="icon-button" aria-label={`Remove friend ${name(id)}`} disabled={busy} onClick={()=>sharedGroup(id)?c.setConfirm({title:'Can’t remove this friend',body:`You and ${name(id)} are both in the group “${sharedGroup(id).name}”. Leave that group, or remove them from it, before unfriending.`,blocked:true}):c.setConfirm({title:'Remove friend?',body:`Remove ${name(id)} from your friends? They stay in groups they already joined.`,label:'Remove friend',run:()=>removeFriend(me,id)})}><X size={16}/></button></PersonRow>)}</ul>:<p className="muted">No friends yet. Add someone by user ID or email.</p>}
   </div>
   {outgoing.length>0&&<div className="goal-panel"><div className="panel-title"><span><RefreshCw size={15}/>waiting for them [{outgoing.length}]</span></div><ul className="people">{outgoing.map(id=><PersonRow key={id} c={c} id={id} detail={`${c.tag(id)} · request sent`}><button disabled={busy} aria-label={`Cancel request to ${name(id)}`} onClick={()=>act(()=>cancelRequest(me,id))}>Cancel</button></PersonRow>)}</ul></div>}
  </section>
  <ConfirmDialog c={c}/>
 </div>;
}

export function GroupsPage({user,library,onAddPaper,onNewPaper,onLogin,onFriends,sharesVersion=0,openGroup,onMeetingsChanged}){
 const c=useCircle(user);
 const {social,me,busy,act,profile,friends}=c;
 const [active,setActive]=useState(null),[loaded,setLoaded]=useState({group:null,rows:[]}),[sharesLoading,setSharesLoading]=useState(false);
 const [viewing,setViewing]=useState(null),[picking,setPicking]=useState(false),[sharing,setSharing]=useState(null),[layoutChoice,setLayout]=useState(null),[openDeck,setOpenDeck]=useState(null);
 const shareRequest=useRef(0);
 // On phones the group list and the open group are two screens; this is which one shows (wide screens show both).
 const [screen,setScreen]=useState('list');
 useEffect(()=>{if(openGroup?.id){setActive(openGroup.id);setScreen('group');}},[openGroup]);
 // Each group starts on its default view: every tile up to 10 papers, decks by person above that.
 useEffect(()=>{setLayout(null);},[active]);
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
 // My default view for this group (kept in this browser): automatic, all papers, or by person.
 const viewKey=group?`papertrail-group-view-${me}-${group.id}`:'';
 const [viewPref,setViewPrefState]=useState('auto');
 useEffect(()=>{try{setViewPrefState(viewKey&&localStorage.getItem(viewKey)||'auto');}catch{setViewPrefState('auto');}},[viewKey]);
 const setViewPref=v=>{setViewPrefState(v);setLayout(null);try{localStorage.setItem(viewKey,v);}catch{/* private mode */}};
 const [tilesShown,moreTiles]=usePage(`${active}|${layoutChoice}`);
 if(c.gate)return <Gate gate={c.gate} onLogin={onLogin}/>;
 const tiles=buildTiles(shares,me);
 const decksOnly=tiles.length>DECKS_ONLY_THRESHOLD;
 const layout=groupView(tiles.length,viewPref,layoutChoice);
 const name=id=>displayName(profile(id));
 // Papers in my library that resemble what this group has shared (abstract similarity, in the browser).
 const groupDocs=tileDocs(tiles);
 const inGroup=new Set(shares.flatMap(r=>r.paper_keys||[]));
 const candidates=library.filter(p=>!p.sample&&shareKeys(p).length&&!shareKeys(p).some(k=>inGroup.has(k)));
 const ideas=suggestLike(groupDocs,candidates,3);
 const similar=new Map(suggestLike(groupDocs,library.filter(p=>!p.sample),Infinity).map(x=>[x.paper.id,x.score]));
 return <div className={`groups-split ${screen==="group"?"mobile-group":"mobile-list"}`}>
  <aside className="group-list goal-panel" aria-label="Your groups">
   <div className="panel-title"><span><Users size={15}/>groups [{social.groups.length}]</span><button className="icon-button" aria-label="Refresh groups" onClick={()=>act(async()=>{await reloadShares();})}><RefreshCw size={15}/></button></div>
   <button className="primary new-group-button" disabled={busy} onClick={()=>setPicking('new')}><Plus size={15}/>New group</button>
   {social.groups.length?<ul className="group-items" role="tablist" aria-orientation="vertical">{social.groups.map(g=>{const ids=membersOf(g.id);return <li key={g.id}><button role="tab" aria-selected={g.id===active} className={g.id===active?'group-item chosen':'group-item'} onClick={()=>{setActive(g.id);setScreen('group');window.scrollTo?.(0,0);}}>
    <span className="group-item-name">{g.name}{g.owner_id===me&&<Crown size={12} aria-label="you own this group"/>}</span>
    <span className="group-item-meta"><span className="stacked">{ids.slice(0,4).map(id=><Avatar key={id} profile={profile(id)} size={22}/>)}</span><small>{ids.length} {ids.length===1?'member':'members'} · you're {roleLabel(me,g.owner_id,rolesOf(g.id))}</small></span>
    {(()=>{const start=nextMeeting(g.meeting);return start&&<span className="meeting-chip"><Clock size={11}/>{describeMeeting(g.meeting,start)}</span>;})()}
   </button></li>;})}</ul>:<p className="muted small">No groups yet. Use New group to start one.</p>}
  </aside>
  <section className="group-view">
   <button className="mobile-back text-button" onClick={()=>setScreen('list')}><ArrowLeft size={15}/>All groups</button>
   <Feedback c={c}/>
   {!group?<div className="empty"><Users/><h3>No group selected</h3><p>Create a group on the left, add friends to it, then share papers from your library with the “Share with a group” button on a paper.</p></div>:<>
    <div className="group-head goal-panel">
     <div className="group-head-top"><div><div className="eyebrow">{members.length} {members.length===1?'member':'members'} · {tiles.length} {tiles.length===1?'paper':'papers'} · up to {MAX_SHARERS} people per paper</div><h2>{group.name}</h2></div>
      <button onClick={()=>setPicking('info')}><Info size={15}/>Group info</button>
     </div>
     <button className="member-stack" aria-label={`${members.length} members: open group info`} onClick={()=>setPicking('info')}><span className="stacked">{members.slice(0,6).map(id=><Avatar key={id} profile={profile(id)} size={26}/>)}</span>{members.length>6&&<small>+{members.length-6}</small>}<small>{members.map(id=>id===me?'you':name(id)).slice(0,3).join(', ')}{members.length>3?` and ${members.length-3} more`:''}</small></button>
     <MeetingSummary item={{id:group.id,name:group.name}} meeting={group.meeting} canEdit={admin} onEdit={()=>setPicking('meeting')}/>
    </div>
    <div className="section-heading"><h2>shared papers <span>[{tiles.length}]</span></h2>{sharesLoading&&<span className="subtle">loading…</span>}</div>
    {decksOnly&&<p className="muted small">More than {DECKS_ONLY_THRESHOLD} papers: shown by person. Open a deck to search its papers.</p>}{tiles.length>0&&!decksOnly&&<div className="tabs layout-toggle" role="tablist" aria-label="Show shared papers"><button role="tab" aria-selected={layout==='people'} className={layout==='people'?'active':''} onClick={()=>setLayout('people')}><Users size={14}/>By person</button><button role="tab" aria-selected={layout==='all'} className={layout==='all'?'active':''} onClick={()=>setLayout('all')}><Layers size={14}/>All papers</button></div>}
    {tiles.length>0&&layout==='people'?<div className="deck-grid">{decksByPerson(tiles).map(d=>{const top=d.tiles[0].version.paper||{};return <button key={d.user_id} className={`deck-card stack-${Math.min(d.tiles.length,3)}`} aria-label={`${d.user_id===me?'Your':`${name(d.user_id)}'s`} shared papers: ${d.tiles.length}`} onClick={()=>setOpenDeck(d.user_id)}>
      <span className="deck-head"><Avatar profile={profile(d.user_id)} id={d.user_id} size={34}/><span><strong>{d.user_id===me?'You':name(d.user_id)}</strong><small>{d.tiles.length} {d.tiles.length===1?'paper':'papers'}</small></span></span>
      <span className="paper-meta">{[top.venue||'RESEARCH PAPER',top.year].filter(Boolean).join(' · ')}</span><strong className="deck-title">{top.title}</strong><span className="deck-takeaway">{top.takeaway||'No takeaway in this version.'}</span>
      {d.tiles.length>1&&<span className="deck-more">+{d.tiles.length-1} more · open deck</span>}</button>;})}</div>
     :tiles.length?<><div className="paper-grid shared-grid">{tiles.slice(0,tilesShown).map(t=><SharedTile key={t.id} tile={t} me={me} profile={profile} library={library} busy={busy} onView={setViewing} onAdd={onAddPaper} onUnshare={v=>c.setConfirm({title:'Unshare this paper?',body:`Remove your version of “${v.paper?.title}” from “${group.name}”? Members lose access to your notes and PDF for it. Your own library is not affected.`,label:'Unshare',run:async()=>{await unshare(v.group_id,me,v.tile_id);await reloadShares();return 'Removed your copy from the group.';}})} onTakeDown={admin?v=>c.setConfirm({title:'Take down this version?',body:`Remove ${name(v.user_id)}'s version of “${v.paper?.title}” from “${group.name}”? Their own library is not affected.`,label:'Take down',run:()=>unshare(v.group_id,v.user_id,v.tile_id).then(reloadShares)}):null}/>)}</div><ShowMore shown={tilesShown} total={tiles.length} hint="By person groups them into decks." onMore={moreTiles}/></>
     :!sharesLoading&&<div className="empty"><BookOpen/><h3>Nothing shared yet</h3><p>Open a paper in your library and choose “Share with a group”.</p></div>}
    {ideas.length>0&&<div className="goal-suggest group-suggest"><div className="tiles-label">suggested to share · similar to this group's papers</div><ul>{ideas.map(x=><li key={x.paper.id}><span className="goal-suggest-title"><strong>{x.paper.title}</strong><small><b>{percent(x.score)}</b> match{x.shared.length?` · ${x.shared.join(', ')}`:''}</small></span><button disabled={busy} aria-label={`Share ${x.paper.title}…`} onClick={()=>setSharing(x.paper)}><Share2 size={14}/>Share…</button></li>)}</ul></div>}
   </>}
  </section>
  {group&&<button className="fab" aria-label={`Add papers to ${group.name}`} title="Add papers to this group" onClick={()=>setPicking(true)}><Plus size={26}/></button>}
  {picking==='info'&&group&&<Modal title={group.name} wide onClose={()=>setPicking(false)}><div className="modal-body group-info">
   <RenameField label="group" value={group.name} canEdit={admin} onSave={async n=>{await renameGroup(group.id,n);await c.refresh();onMeetingsChanged?.();}}/>
   <div className="eyebrow">{members.length} {members.length===1?'member':'members'} · {tiles.length} {tiles.length===1?'paper':'papers'} · you're {roleLabel(me,group.owner_id,roles)}</div>
   <h3>Default view</h3>
   <fieldset className="segmented view-pref" aria-label="Default view for shared papers">{[['auto','Automatic'],['all','All papers'],['people','By person']].map(([v,l])=><label key={v} className={viewPref===v?'on':''}><input type="radio" name="view-pref" value={v} checked={viewPref===v} onChange={()=>setViewPref(v)}/>{l}</label>)}</fieldset>
   <p className="muted small">{viewPref==='auto'?`All papers up to ${DECK_THRESHOLD}, by person above that.`:viewPref==='all'?'Every paper as a tile.':'One deck per person, whatever the number of papers.'} Above {DECKS_ONLY_THRESHOLD} papers it's always by person. Only you see this setting.</p>
   <h3>Meeting time</h3>
   {group.meeting||admin?<MeetingSummary compact item={{id:group.id,name:group.name}} meeting={group.meeting} canEdit={admin} onEdit={()=>setPicking('meeting')}/>:<p className="muted small">No meeting time set. Admins can add one.</p>}
   <h3>Members</h3>
   <ul className="member-row member-list" aria-label="Members">{[...members].sort((a,b)=>(b===group.owner_id)-(a===group.owner_id)||(roles[b]==='admin')-(roles[a]==='admin')).map(id=>{const may=memberActions({me,ownerId:group.owner_id,roles,target:id}),role=roleLabel(id,group.owner_id,roles);return <li key={id} className={`member-chip ${role}`}><Avatar profile={profile(id)} size={24}/><span>{id===me?'you':name(id)}</span>
      {role!=='member'&&<span className="role-badge" title={role==='owner'?'Owner: created the group; always an admin':'Admin: can add and remove people'}>{role==='owner'?<Crown size={11}/>:<ShieldCheck size={11}/>}{role}</span>}
      {may.promote&&<button className="icon-button" aria-label={`Make ${name(id)} an admin`} title="Make admin" disabled={busy} onClick={()=>act(async()=>{await setMemberRole(group.id,id,'admin');return `${name(id)} is now an admin of “${group.name}”.`;})}><ShieldPlus size={14}/></button>}
      {may.demote&&<button className="icon-button" aria-label={`Make ${name(id)} a member`} title="Remove admin rights" disabled={busy} onClick={()=>act(async()=>{await setMemberRole(group.id,id,'member');return `${name(id)} is now a member of “${group.name}”.`;})}><ShieldMinus size={14}/></button>}
      {may.remove&&<button className="icon-button" aria-label={`Remove ${name(id)} from group`} title="Remove from group" disabled={busy} onClick={()=>c.setConfirm({title:'Remove from group?',body:`Remove ${name(id)} from “${group.name}”? Papers they shared here are removed too.`,label:'Remove',run:()=>removeMember(group.id,id).then(reloadShares)})}><X size={13}/></button>}</li>;})}</ul>
   {!admin&&<p className="muted small">You're a member: you can share papers and leave. Admins add and remove people.</p>}
     {admin&&<div className="group-actions">{friends.length?<button disabled={busy} onClick={()=>setPicking('people')}><UserPlus size={15}/>Add people</button>
      :<span className="muted small">No friends to add yet. <button className="text-button link" onClick={onFriends}>Add friends</button></span>}<button disabled={busy} onClick={()=>setPicking('invite')}><Mail size={15}/>Invite by email</button></div>}
    
   <div className="modal-actions group-info-actions">{owner?<button className="danger" disabled={busy} onClick={()=>c.setConfirm({title:'Delete group?',body:`Delete “${group.name}” for everyone? Shared papers in it are removed; everyone's own libraries are untouched.`,label:'Delete group',run:()=>deleteGroup(group.id)})}><Trash2 size={15}/>Delete group</button>
       :<button disabled={busy} onClick={()=>c.setConfirm({title:'Leave group?',body:`Leave “${group.name}”? Papers you shared here are removed from it.`,label:'Leave group',run:()=>removeMember(group.id,me)})}><LogOut size={15}/>Leave group</button>}
     <button onClick={()=>setPicking(false)}>Done</button></div>
  </div></Modal>}
  {picking==='new'&&<NewGroupDialog friends={friends} profile={profile} onClose={()=>setPicking(false)} onCreate={async({name:n,people,view,meeting})=>{
   const id=await createGroup(n);
   if(view!=='auto')try{localStorage.setItem(`papertrail-group-view-${me}-${id}`,view);}catch{/* private mode */}
   // Add each friend; one that fails doesn't stop the rest, and the group is created either way.
   const failed=[];for(const f of people){try{await addMember(id,f);}catch{failed.push(displayName(profile(f)));}}
   await c.refresh();setActive(id);setScreen('group');setPicking(meeting?{meetingFor:id}:false);
   c.setNotice(`Created “${n}”${people.length-failed.length?` with ${people.length-failed.length} ${people.length-failed.length===1?'friend':'friends'}`:''}.${failed.length?` Could not add ${failed.join(', ')}.`:''}`);
  }}/>}
  {picking?.meetingFor&&(()=>{const g=social.groups.find(x=>x.id===picking.meetingFor);return g&&<MeetingEditor title={`Meeting time for ${g.name}`} meeting={g.meeting} onClose={()=>setPicking(false)} onSave={async m=>{await setGroupMeeting(g.id,m);await c.refresh();onMeetingsChanged?.();}}/>;})()}
  {picking==='meeting'&&group&&<MeetingEditor title={`Meeting time for ${group.name}`} meeting={group.meeting} onClose={()=>setPicking(false)} onSave={async m=>{await setGroupMeeting(group.id,m);await c.refresh();onMeetingsChanged?.();}}/>}
  {picking==='invite'&&group&&<InviteDialog kind="group" target={group.id} targetName={group.name} inviterName={displayName(profile(me))} onClose={()=>{setPicking('info');c.refresh();}}/>}
  {picking==='people'&&group&&<FriendPicker title={`Add people to ${group.name}`} what="group" friends={friends} members={members} profile={profile} onClose={()=>setPicking(false)} onAdd={async id=>{await addMember(group.id,id);await c.refresh();}}/>}
  {openDeck&&(()=>{const d=decksByPerson(tiles).find(x=>x.user_id===openDeck);return d&&<DeckModal title={`${openDeck===me?'Your':`${name(openDeck)}'s`} shared papers`} deck={d} render={(t,pick)=><SharedTile key={t.id} tile={t} initial={pick} me={me} profile={profile} library={library} busy={busy} onView={setViewing} onAdd={onAddPaper} onUnshare={v=>c.setConfirm({title:'Unshare this paper?',body:`Remove your version of “${v.paper?.title}” from “${group.name}”? Members lose access to your notes and PDF for it. Your own library is not affected.`,label:'Unshare',run:async()=>{await unshare(v.group_id,me,v.tile_id);await reloadShares();return 'Removed your copy from the group.';}})} onTakeDown={admin?v=>c.setConfirm({title:'Take down this version?',body:`Remove ${name(v.user_id)}'s version of “${v.paper?.title}” from “${group.name}”? Their own library is not affected.`,label:'Take down',run:()=>unshare(v.group_id,v.user_id,v.tile_id).then(reloadShares)}):null}/>} onClose={()=>setOpenDeck(null)}/>;})()}
  {sharing&&<ShareDialog paper={sharing} user={user} onClose={()=>{setSharing(null);reloadShares();}}/>}
  {picking===true&&group&&<PaperPicker title={`Add papers to ${group.name}`} papers={library} already={new Set(library.filter(p=>shares.some(r=>r.user_id===me&&r.paper_id===String(p.id))).map(p=>p.id))} alreadyLabel="in group" sharing requireKeys hideSamples similar={similar} similarLabel="Abstract similarity to this group's papers" busy={busy}
   removeHint="To take a paper out, use Unshare on its tile." extra={<button className="primary" onClick={()=>{setPicking(false);onNewPaper(group.id);}}><FilePlus size={15}/>New paper</button>}
   onClose={()=>setPicking(false)} onAdd={async(chosen,include)=>{const failed=[];for(const p of chosen){try{await sharePaper(group.id,p,include);}catch(e){failed.push(`${p.title}: ${e.message}`);}}await reloadShares();if(failed.length)throw new Error(failed.join(' '));}}/>}
  {viewing&&<VersionModal version={viewing} profile={profile(viewing.user_id)} mine={viewing.user_id===me} onClose={()=>setViewing(null)}/>}
  <ConfirmDialog c={c}/>
 </div>;
}

/** Share papers from my library into one group, or add a new paper and share it. */

/** One paper in a group. Each circle is one person's version; pick a circle to read theirs. */
function SharedTile({tile,me,profile,library,busy,onView,onAdd,onUnshare,onTakeDown,initial}){
 const [pick,setPick]=useState(initial||tile.versions[0].user_id);
 const v=tile.versions.find(x=>x.user_id===pick)||tile.versions[0],p=v.paper||{};
 const owned=inLibrary(v.paper_keys||[],library);
 return <article className="paper-card shared-tile" aria-label={p.title}>
  <div className="sharer-head"><div className="sharer-strip" role="tablist" aria-label={`People who shared ${p.title}`}>{tile.versions.map(x=><button key={x.user_id} role="tab" aria-selected={x.user_id===v.user_id} aria-label={`${x.user_id===me?'Your':`${displayName(profile(x.user_id))}'s`} version`} className={x.user_id===v.user_id?'sharer active':'sharer'} onClick={()=>setPick(x.user_id)}><Avatar profile={profile(x.user_id)} id={x.user_id} size={32}/></button>)}</div><span className="sharer-count" title={`Up to ${MAX_SHARERS} people can share one paper`}>{tile.versions.length}/{MAX_SHARERS} {tile.versions.length===1?'version':'versions'}</span></div>
  <div className="paper-meta">{p.venue||'RESEARCH PAPER'}{p.year&&<> <span>·</span> {p.year}</>}</div>
  <h3>{p.title}</h3>
  <p className="shared-by">{v.user_id===me?'your version':`${displayName(profile(v.user_id))}'s version`} · {p.status||'To read'} · {when(v.shared_at)}</p>
  <p className="shared-takeaway">{p.takeaway||<span className="muted">No takeaway in this version.</span>}</p>
  {(()=>{const avg=groupRatings(tile.versions);return avg.length>0&&<div className="group-ratings" aria-label="Group ratings"><span className="community-label">group relevance</span>{avg.map(r=><span key={r.category} className="community-row" title={`${r.count} ${r.count===1?'rating':'ratings'}`}><span className="community-topic">{r.category}</span><StarRow value={r.avg}/><b>{r.avg.toFixed(1)}</b><small>({r.count})</small></span>)}</div>;})()}
  {(p.pdf||p.notes)&&<div className="shared-extras">{p.pdf&&<span><FileText size={12}/>annotated PDF</span>}{p.notes&&<span><NotebookPen size={12}/>notes</span>}</div>}
  <div className="shared-actions"><button onClick={()=>onView(v)}>Read version</button>{safeUrl(p.url)&&<a className="button" href={safeUrl(p.url)} target="_blank" rel="noreferrer" aria-label={`Original paper: ${p.title}`}>Original paper <ArrowUpRight size={14}/></a>}{owned?<span className="in-library"><Check size={13}/>in your library</span>:<button disabled={busy} onClick={()=>onAdd(p)}><Plus size={14}/>Add to my library</button>}{v.user_id===me&&<button className="danger" disabled={busy} onClick={()=>onUnshare(v)}>Unshare</button>}{v.user_id!==me&&onTakeDown&&<button className="danger" disabled={busy} title="Admins can remove versions from the group" onClick={()=>onTakeDown(v)}>Take down</button>}</div>
 </article>;
}

/** One person's version of a paper: who, summary, ratings, notes, and their annotated PDF. */
export function VersionBody({version,profile,mine}){
 const p=version.paper||{};
 const [pdfError,setPdfError]=useState(''),[opening,setOpening]=useState(false);
 // Members get a short-lived signed link; storage rules allow it only while the PDF is shared with their group.
 async function openPdf(){setOpening(true);setPdfError('');try{const url=await pdfUrl({id:p.pdf.path,local:false});const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.click();}catch(e){setPdfError(e.message||'Could not open the PDF.');}finally{setOpening(false);}}
 return <div className="version-body">
  <div className="version-by"><Avatar profile={profile} id={version.user_id} size={36}/><span><strong>{mine?'You':displayName(profile)}</strong><small>shared {when(version.shared_at)} · {p.status||'To read'}</small></span></div>
  <div className="paper-meta">{[p.venue,p.year].filter(Boolean).join(' · ')}</div><h2>{p.title}</h2><p>{shortAuthors(p.authors||'')}</p>
  {p.topics?.length>0&&<div className="tags">{p.topics.map(t=><span key={t} className="tag blue">{t}</span>)}</div>}
  {(p.pdf||safeUrl(p.url))&&<div className="detail-actions">{p.pdf&&<button disabled={opening} onClick={openPdf}><FileText size={15}/>{opening?'Opening…':'Open annotated PDF'}</button>}{safeUrl(p.url)&&<a className="button" href={safeUrl(p.url)} target="_blank" rel="noreferrer">Original paper <ArrowUpRight size={15}/></a>}</div>}
  {pdfError&&<div className="alert error" role="alert">{pdfError}</div>}
  <div className="takeaway-box"><span>// takeaway</span><p>{p.takeaway||'No takeaway in this version.'}</p></div>
  <div className="summary-grid">{[['methods','Methods'],['findings','Key findings'],['limitations','Limitations'],['nextSteps','Where this leads']].map(([key,label])=><section key={key}><h3>{label}</h3><Points text={p[key]}/></section>)}</div>
  {p.abstract&&<section className="paper-abstract"><h3>Abstract</h3><p className="preserve">{p.abstract}</p></section>}
  {p.ratings&&Object.keys(p.ratings).length>0&&<div className="my-ratings"><span className="community-label">{mine?'your':`${displayName(profile)}'s`} relevance ratings</span>{Object.entries(p.ratings).map(([t,n])=><span key={t} className="community-row"><span className="community-topic">{t}</span><StarRow value={n}/><b>{n}/5</b></span>)}</div>}
  {p.notes&&<section className="paper-abstract shared-notes"><h3>{mine?'Your':`${displayName(profile)}'s`} reading notes</h3><p className="preserve">{p.notes}</p></section>}
  <p className="muted small">{mine?'You shared':'Shared'} {includeText({notes:!!p.notes,pdf:!!p.pdf,ratings:!!(p.ratings&&Object.keys(p.ratings).length)})}.</p>
 </div>;
}
function VersionModal({version,profile,mine,onClose}){
 return <Modal title={mine?'Your shared version':`${displayName(profile)}'s version`} wide onClose={onClose}><div className="modal-body detail"><VersionBody version={version} profile={profile} mine={mine}/></div></Modal>;
}

/** Pick which groups a library paper is shared with. */
/** A confirmation shown on top of another pop-up. */
function ConfirmUnshare({what,where,onCancel,onConfirm}){
 return <Modal title="Unshare this paper?" onClose={onCancel}><div className="modal-body"><p>Remove “{what}” from “{where}”? Members lose access to your notes and PDF for it. Your own library is not affected.</p><div className="modal-actions"><button onClick={onCancel}>Keep sharing</button><button className="danger" onClick={onConfirm}>Unshare</button></div></div></Modal>;
}
/** What goes along with the summary: both ticked by default. */
export function ShareOptions({value,onChange,pdfAvailable=true,note}){
 const set=(k,v)=>onChange({...value,[k]:v});
 return <fieldset className="share-options"><legend>Share with the summary</legend>
  <label className={value.pdf&&pdfAvailable?'picker-row on':'picker-row'}><input type="checkbox" checked={value.pdf&&pdfAvailable} disabled={!pdfAvailable} onChange={e=>set('pdf',e.target.checked)}/><span><strong><FileText size={13}/> Annotated PDF</strong><small>{pdfAvailable?'Members can open your annotated PDF.':'No uploaded PDF on this paper yet.'}</small></span></label>
  <label className={value.notes?'picker-row on':'picker-row'}><input type="checkbox" checked={value.notes} onChange={e=>set('notes',e.target.checked)}/><span><strong><NotebookPen size={13}/> Personal notes</strong><small>Your reading notes, as written.</small></span></label>
  <label className={value.ratings?'picker-row on':'picker-row'}><input type="checkbox" checked={value.ratings} onChange={e=>set('ratings',e.target.checked)}/><span><strong><Star size={13}/> Star ratings</strong><small>Your topic relevance stars, averaged with the group's.</small></span></label>
  <p className="muted small">{note||'The title, links, status, takeaway, and summary sections are always shared.'}</p>
 </fieldset>;
}
const sameInclude=(a,b)=>!!a.notes===!!b.notes&&!!a.pdf===!!b.pdf&&!!a.ratings===!!b.ratings;
const includeText=inc=>{const parts=[inc.pdf&&'PDF',inc.notes&&'notes',inc.ratings&&'ratings'].filter(Boolean);return parts.length?`with ${parts.length>1?parts.slice(0,-1).join(', ')+' & '+parts.at(-1):parts[0]}`:'summary only';};
/** Read-only stars, rounded to the nearest whole star. */
function StarRow({value,size=12}){return <span className="stars" aria-hidden="true">{[1,2,3,4,5].map(n=><Star key={n} size={size} className={n<=Math.round(value)?'on':''}/>)}</span>;}

/** Pick which groups a library paper is shared with, and what goes with it. */
export function ShareDialog({paper,user,onClose}){
 const [social,refresh]=useSocial(user);
 const hasPdf=!!sharablePdf(paper);
 const [include,setInclude]=useState({...SHARE_ALL}),[confirming,setConfirming]=useState(null);
 const [shared,setShared]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const loadStatus=useCallback(async()=>{try{setShared(await sharesOf(paper));}catch(e){setError(e.message);}},[paper]);
 useEffect(()=>{loadStatus();},[loadStatus]);
 const shareable=shareKeys(paper).length>0;
 const effective={notes:include.notes,pdf:include.pdf&&hasPdf,ratings:include.ratings};
 async function run(g,fn){setBusy(g.id);setError('');try{await fn();await Promise.all([loadStatus(),refresh()]);}catch(e){setError(e.message);}finally{setBusy('');}}
 return <Modal title="Share with a group" onClose={onClose}><div className="modal-body">
  <p className="muted">Share “{paper.title}” with your groups. Later edits update the shared copy.</p>
  <ShareOptions value={include} onChange={setInclude} pdfAvailable={hasPdf}/>
  {error&&<div className="alert error" role="alert">{error}</div>}
  {!shareable?<p>Add a DOI, arXiv link, or a longer title so friends' copies of this paper can be matched.</p>
  :social.loading||!shared?<p className="muted">Loading your groups…</p>
  :social.error?<p>{social.error}</p>
  :!social.groups.length?<p>You are not in any groups yet. Create one on the Groups page.</p>
  :<ul className="share-list">{social.groups.map(g=>{const rows=shared.filter(r=>r.group_id===g.id),mine=rows.find(r=>r.user_id===user.id),count=new Set(rows.map(r=>r.user_id)).size,full=!mine&&count>=MAX_SHARERS,was=mine&&includeOf({include:mine.include});
   return <li key={g.id}><span><strong>{g.name}</strong><small>{mine?`shared ${includeText({...was,pdf:was.pdf&&hasPdf})} · `:''}{count?`${count}/${MAX_SHARERS} people shared this paper`:'not shared here yet'}</small></span>
    <span className="share-buttons">{mine&&!sameInclude({...was,pdf:was.pdf&&hasPdf},effective)&&<button className="primary" disabled={!!busy} aria-label={`Update what is shared with ${g.name}`} onClick={()=>run(g,()=>sharePaper(g.id,paper,effective))}>Update</button>}
     {mine?<button disabled={!!busy} aria-label={`Unshare from ${g.name}`} onClick={()=>setConfirming({group:g,tile:mine.tile_id})}>{busy===g.id?'Saving…':<><Check size={14}/>Shared</>}</button>
      :<button className="primary" disabled={!!busy||full} aria-label={`Share to ${g.name}`} onClick={()=>run(g,()=>sharePaper(g.id,paper,effective))}>{busy===g.id?'Saving…':full?'Full':<><Share2 size={14}/>Share</>}</button>}</span></li>;})}</ul>}
  {confirming&&<ConfirmUnshare what={paper.title} where={confirming.group.name} onCancel={()=>setConfirming(null)} onConfirm={()=>{const x=confirming;setConfirming(null);run(x.group,()=>unshare(x.group.id,user.id,x.tile));}}/>}
  <div className="modal-actions"><button onClick={onClose}>Done</button></div>
 </div></Modal>;
}

/** Account details for the signed-in reader: who they are, their user ID, and a summary of their library. */
export function AccountDetails({user,stats,onSignOut,onFriends}){
 const [social]=useSocial(user);
 const [copied,setCopied]=useState(false);
 const meta=user.user_metadata||{};
 const mine=social.profiles.find(p=>p.id===user.id);
 const profile={id:user.id,email:user.email,display_name:mine?.display_name||meta.full_name||meta.name||'',avatar_url:mine?.avatar_url||meta.avatar_url||meta.picture||'',handle:mine?.handle};
 const {friends}=friendLists(social.friendships,user.id);
 // An account can have several sign-in methods (e.g. created with email, later linked to Google).
 const providers=[...new Set([...(user.app_metadata?.providers||[]),user.app_metadata?.provider].filter(Boolean))].sort((a,b)=>(b==='google')-(a==='google'));
 const providerName=p=>({google:'Google',email:'email'}[p]||p);
 const date=iso=>iso?new Date(iso).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):'—';
 const numbers=[['papers',stats.papers],['read',stats.read],['projects',stats.projects],['friends',social.loading||social.error?'—':friends.length],['groups',social.loading||social.error?'—':social.groups.length]];
 return <div className="account">
  <div className="account-head"><Avatar profile={profile} size={56}/><div><strong>{displayName(profile)}</strong><span>{user.email}</span></div></div>
  <dl className="account-rows">
   <div><dt>User ID</dt><dd>{profile.handle?<><code>@{profile.handle}</code><button className="text-button" onClick={()=>navigator.clipboard?.writeText(profile.handle).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),1500);}).catch(()=>{})}>{copied?<><Check size={13}/>Copied</>:'Copy'}</button></>:<span className="muted">{social.loading?'loading…':'not set up yet'}</span>}</dd></div>
   <div><dt>Signed in with</dt><dd>{providers.length?providers.map(providerName).join(' and '):'email'}</dd></div>
   <div><dt>Member since</dt><dd>{date(user.created_at)}</dd></div>
   <div><dt>Last sign-in</dt><dd>{date(user.last_sign_in_at)}</dd></div>
  </dl>
  <ul className="account-stats" aria-label="Your workspace">{numbers.map(([label,value])=><li key={label}><strong>{value}</strong><span>{label}</span></li>)}</ul>
  <p className="muted small">Your library, notes, projects, and PDFs are private to this account. Signed-in people can find you by name or user ID (never by partial email) and see your name and photo. Friends also see the papers you share with a group or project, and a reading summary (counts and top topics, never titles or notes) that you can hide on the Friends page.</p>
  <div className="modal-actions"><button onClick={onFriends}><UserPlus size={15}/>Friends & user ID</button><button className="danger" onClick={onSignOut}><LogOut size={15}/>Sign out</button></div>
 </div>;
}

/** Pop-up for friend requests that arrived since the reader last saw them. */
export function RequestToast({requests,onView,onClose}){
 if(!requests?.length)return null;
 const first=requests[0],name=displayName(first.profile),more=requests.length-1;
 return <div className="request-toast" role="status" aria-live="polite" aria-label="New friend request">
  <Avatar profile={first.profile} size={38}/>
  <div><strong>{more?`${requests.length} new friend requests`:'New friend request'}</strong><span>{name}{first.profile.handle?` (@${first.profile.handle})`:''}{more?` and ${more} more`:''} {more?'want':'wants'} to be friends.</span>
   <div className="toast-actions"><button className="primary" onClick={onView}>View</button><button onClick={onClose}>Later</button></div></div>
  <button className="icon-button" aria-label="Dismiss" onClick={onClose}><X size={15}/></button>
 </div>;
}

/** Pop-up to add friends to a group or project: search by name, user ID, or email, then Add. */
export function FriendPicker({title,what,friends,members,profile,onAdd,onClose}){
 const [query,setQuery]=useState(''),[adding,setAdding]=useState(''),[error,setError]=useState(''),[added,setAdded]=useState([]);
 const q=query.trim().toLowerCase().replace(/^@/,'');
 const inside=id=>members.includes(id)||added.includes(id);
 const shown=friends.filter(id=>{const p=profile(id);return !q||[displayName(p),p.handle,p.email].filter(Boolean).join(' ').toLowerCase().includes(q);})
  .sort((a,b)=>inside(a)-inside(b)||displayName(profile(a)).localeCompare(displayName(profile(b))));
 async function add(id){setAdding(id);setError('');try{await onAdd(id);setAdded(a=>[...a,id]);}catch(e){setError(e.message||'Could not add them.');}finally{setAdding('');}}
 return <Modal title={title} onClose={()=>{if(!adding)onClose();}}><div className="modal-body friend-picker">
  <label className="search"><Search size={16}/><input aria-label="Search friends" placeholder="search by name, @user_id, or email" value={query} onChange={e=>setQuery(e.target.value)} autoFocus/></label>
  {error&&<div className="alert error" role="alert">{error}</div>}
  {shown.length?<ul className="people picker-people">{shown.map(id=>{const p=profile(id),done=inside(id);return <li key={id}><Avatar profile={p}/><span><strong>{displayName(p)}</strong><small>{p.handle?`@${p.handle}`:p.email||''}</small></span>
   {done?<span className="in-library"><Check size={13}/>{added.includes(id)?'Added':`In this ${what}`}</span>:<button className="primary" disabled={!!adding} aria-label={`Add ${displayName(p)}`} onClick={()=>add(id)}>{adding===id?'Adding…':<><Plus size={14}/>Add</>}</button>}</li>;})}</ul>
   :<p className="muted">{friends.length?'No friends match that search.':'You have no friends to add yet. Add some on the Friends page first.'}</p>}
  <p className="muted small">Only friends can be added. Find new people by user ID on the Friends page.</p>
  <div className="modal-actions"><button onClick={onClose} disabled={!!adding}>Done</button></div>
 </div></Modal>;
}

/**
 * Invite someone by email to papertrail (friend), a group, or a project. The server emails it from
 * pleasejoin@papertrail.blog; if that isn't possible, the link can be copied or sent from your own email app.
 */
export function InviteDialog({kind,target=null,targetName='',inviterName,onClose}){
 const [email,setEmail]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null),[pending,setPending]=useState([]),[copied,setCopied]=useState('');
 const load=useCallback(async()=>{try{setPending(await listInvites(kind,target));}catch{/* invites not set up yet */}},[kind,target]);
 useEffect(()=>{load();},[load]);
 async function send(e){e.preventDefault();setBusy(true);setError('');setResult(null);try{const inv=await createInvite(email.trim(),kind,target);const problem=await emailInvite(inv.id);setResult({...inv,problem});setEmail('');await load();}catch(err){setError(err.message||'Could not create the invite.');}finally{setBusy(false);}}
 const mailto=inv=>{const m=inviteEmail({inviterName,kind,targetName,link:inviteLink(inv.token),expiresAt:inv.expires_at});return `mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}`;};
 const copy=inv=>navigator.clipboard?.writeText(inviteLink(inv.token)).then(()=>{setCopied(inv.id);setTimeout(()=>setCopied(''),1500);}).catch(()=>{});
 const date=iso=>new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric'});
 return <Modal title="Invite by email" onClose={()=>{if(!busy)onClose();}}><div className="modal-body invite-dialog">
  <p>Invite someone to {inviteWhat(kind,targetName)}. They get an email from <b>pleasejoin@papertrail.blog</b> with a link that works once, for 7 days, when they sign in with that email address. Accepting also makes you friends.</p>
  <form className="inline-form" onSubmit={send}><input type="email" aria-label="Email to invite" placeholder="name@university.edu" value={email} onChange={e=>setEmail(e.target.value)} required autoFocus/><button className="primary" disabled={busy||!email.trim()} type="submit">{busy?'Sending…':<><Mail size={15}/>Send invite</>}</button></form>
  {error&&<div className="alert error" role="alert">{error}</div>}
  {result&&(result.problem
   ?<div className="invite-fallback" role="status"><strong>Invite ready, but the email didn't go out.</strong><span>{result.problem} You can send it yourself:</span><div className="share-buttons"><button onClick={()=>copy(result)}>{copied===result.id?<><Check size={14}/>Copied</>:'Copy invite link'}</button><a className="button" href={mailto(result)}>Open in email app</a></div></div>
   :<div className="alert" role="status">Invite emailed to {result.email}.</div>)}
  {pending.length>0&&<><h3>Waiting to be accepted</h3><ul className="share-list">{pending.map(inv=><li key={inv.id}><span><strong>{inv.email}</strong><small>{inv.emailed_at?'emailed':'not emailed yet'} · expires {date(inv.expires_at)}</small></span>
   <span className="share-buttons"><button onClick={()=>copy(inv)} aria-label={`Copy invite link for ${inv.email}`}>{copied===inv.id?'Copied':'Copy link'}</button><a className="button" href={mailto(inv)} aria-label={`Email ${inv.email} from your email app`}>Email app</a><button className="danger" aria-label={`Cancel invite for ${inv.email}`} onClick={async()=>{try{await cancelInvite(inv.id);await load();}catch(err){setError(err.message);}}}>Cancel</button></span></li>)}</ul></>}
  <div className="modal-actions"><button onClick={onClose} disabled={busy}>Done</button></div>
 </div></Modal>;
}

/**
 * A paper several people added (in a shared project): pick a person to read their version.
 * Mirrors group tiles, including the 10-version cap.
 */
export function PaperVersionsModal({tile,me,profile,library,where='this project',onClose,onOpenPaper,onAddPaper,onRemoveMine,onTakeDown}){
 const [pick,setPick]=useState(tile.versions[0].user_id),[confirm,setConfirm]=useState(null);
 const v=tile.versions.find(x=>x.user_id===pick)||tile.versions[0],p=v.paper||{},mine=v.user_id===me;
 const own=library.find(x=>String(x.id)===String(v.paper_id)&&mine)||(v.paper_keys||[]).length&&library.find(x=>shareKeys(x).some(k=>(v.paper_keys||[]).includes(k)));
 return <Modal title={p.title||'Paper'} wide onClose={onClose}><div className="modal-body detail">
  <div className="sharer-head"><div className="sharer-strip" role="tablist" aria-label="People who added this paper">{tile.versions.map(x=><button key={x.user_id} role="tab" aria-selected={x.user_id===v.user_id} aria-label={`${x.user_id===me?'Your':`${displayName(profile(x.user_id))}'s`} version`} className={x.user_id===v.user_id?'sharer active':'sharer'} onClick={()=>setPick(x.user_id)}><Avatar profile={profile(x.user_id)} id={x.user_id} size={34}/></button>)}</div><span className="sharer-count" title={`Up to ${MAX_SHARERS} people can add one paper`}>{tile.versions.length}/{MAX_SHARERS} {tile.versions.length===1?'version':'versions'}</span></div>
  <VersionBody version={v} profile={profile(v.user_id)} mine={mine}/>
  <div className="modal-actions version-actions">
   {own?<button onClick={()=>onOpenPaper(own)}><BookOpen size={15}/>{mine?'Open my notes':'Open my copy'}</button>:<button onClick={()=>onAddPaper(p)}><Plus size={15}/>Add to my library</button>}
   {mine&&<button className="danger" onClick={()=>setConfirm('mine')}>Remove my version</button>}
   {!mine&&onTakeDown&&<button className="danger" onClick={()=>setConfirm('other')}>Take down</button>}
   <button onClick={onClose}>Done</button>
  </div>
  {confirm&&<Modal title={confirm==='mine'?'Remove your version?':'Take down this version?'} onClose={()=>setConfirm(null)}><div className="modal-body"><p>{confirm==='mine'?`Remove your version of “${p.title}” from ${where}? Members lose access to your notes and PDF for it.`:`Remove ${displayName(profile(v.user_id))}'s version of “${p.title}” from ${where}? Their own library is not affected.`}</p><div className="modal-actions"><button onClick={()=>setConfirm(null)}>Cancel</button><button className="danger" onClick={async()=>{const which=confirm;setConfirm(null);await (which==='mine'?onRemoveMine(v):onTakeDown(v));onClose();}}>{confirm==='mine'?'Remove':'Take down'}</button></div></div></Modal>}
 </div></Modal>;
}

/** New group: name, friends to add, my default view, and whether to set a meeting time next. */
function NewGroupDialog({friends,profile,onCreate,onClose}){
 const [name,setName]=useState(''),[people,setPeople]=useState(()=>new Set()),[view,setView]=useState('auto'),[meeting,setMeeting]=useState(false),[query,setQuery]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const q=query.trim().toLowerCase().replace(/^@/,'');
 const shown=friends.filter(id=>{const p=profile(id);return !q||[displayName(p),p.handle,p.email].filter(Boolean).join(' ').toLowerCase().includes(q);}).sort((a,b)=>displayName(profile(a)).localeCompare(displayName(profile(b))));
 const toggle=id=>setPeople(prev=>{const next=new Set(prev);next.has(id)?next.delete(id):next.add(id);return next;});
 async function submit(e){e.preventDefault();const n=name.trim();if(!n){setError('Give the group a name.');return;}setSaving(true);setError('');try{await onCreate({name:n,people:[...people],view,meeting});}catch(err){setError(err.message||'Could not create the group.');setSaving(false);}}
 return <Modal title="New group" wide onClose={()=>{if(!saving)onClose();}}><form className="modal-body new-group" onSubmit={submit}>
  {error&&<div className="alert error" role="alert">{error}</div>}
  <label>Group name<input aria-label="Group name" required maxLength={60} placeholder="e.g. Memory systems reading club" value={name} onChange={e=>setName(e.target.value)} autoFocus/></label>
  <h3>Members <span className="muted">({people.size} selected · you're the owner and an admin)</span></h3>
  {friends.length?<>{friends.length>6&&<label className="search"><Search size={16}/><input aria-label="Search friends" placeholder="search by name, @user_id, or email" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
   <ul className="people picker-people new-group-people">{shown.map(id=>{const p=profile(id);return <li key={id}><label className="picker-check"><input type="checkbox" checked={people.has(id)} onChange={()=>toggle(id)} aria-label={`Add ${displayName(p)}`}/><Avatar profile={p}/><span className="picker-check-text"><strong>{displayName(p)}</strong><small>{p.handle?`@${p.handle}`:p.email||''}</small></span></label></li>;})}</ul>
   {!shown.length&&<p className="muted small">No friends match that search.</p>}</>
   :<p className="muted small">You have no friends to add yet. You can invite people by email from Group info once the group exists.</p>}
  <h3>Default view</h3>
  <fieldset className="segmented view-pref" aria-label="Default view for shared papers">{[['auto','Automatic'],['all','All papers'],['people','By person']].map(([v,l])=><label key={v} className={view===v?'on':''}><input type="radio" name="new-view-pref" value={v} checked={view===v} onChange={()=>setView(v)}/>{l}</label>)}</fieldset>
  <p className="muted small">{view==='auto'?`All papers up to ${DECK_THRESHOLD}, by person above that.`:view==='all'?'Every paper as a tile.':'One deck per person.'} Only you see this; change it any time in Group info.</p>
  <label className="check-row"><input type="checkbox" checked={meeting} onChange={e=>setMeeting(e.target.checked)}/>Set a meeting time next</label>
  <div className="modal-actions"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" disabled={saving||!name.trim()} type="submit">{saving?'Creating…':<><Plus size={15}/>Create group</>}</button></div>
 </form></Modal>;
}

/** One person's deck: their shared papers as tiles, with a search (partial words) and a scrolling grid. */
function DeckModal({title,deck,render,onClose}){
 const [query,setQuery]=useState('');
 const shown=deck.tiles.filter(x=>paperMatches(versionSearchable(x.version),query));
 const [pageN,morePage]=usePage(query);
 return <Modal title={`${title} (${deck.tiles.length})`} wide onClose={onClose}><div className="modal-body deck-modal">
  <label className="search"><Search size={16}/><input aria-label="Search these papers" placeholder="search title, authors, venue, topic… (partial words work)" value={query} onChange={e=>setQuery(e.target.value)} autoFocus/></label>
  <p className="muted small">{query?`${shown.length} of ${deck.tiles.length} match`:`${deck.tiles.length} papers, newest first`}</p>
  <div className="deck-scroll">{shown.length?<><div className="paper-grid shared-grid">{shown.slice(0,pageN).map(x=>render(x.tile,x.version.user_id))}</div><ShowMore shown={pageN} total={shown.length} hint="Search to find a paper." onMore={morePage}/></>:<p className="muted">No papers match “{query}”.</p>}</div>
  <div className="modal-actions"><button onClick={onClose}>Done</button></div>
 </div></Modal>;
}
