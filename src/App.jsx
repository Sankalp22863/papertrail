import React, {useEffect, useRef, useState} from 'react';
import {BookOpen, LayoutGrid, Target, Settings, Search, Plus, ArrowUpRight, ArrowRight, FileText, X, Check, ChevronDown, Upload, LogOut, Download, Library, Square, CheckSquare, Calendar, Star, Maximize2, Layers, Link, Trash2, Pencil, Menu, Terminal, Hash, Activity, Users, Share2, UserPlus, FolderKanban, Bell, Sun, Moon, Network} from 'lucide-react';
import {MindMap} from './MindMap';
import {useTheme} from './theme';
import {cloud, googleEnabled, loadLibrary, saveLibrary, uploadPdf, pdfUrl, removePdf} from './storage';
import {suggestGroups, relatedPapers, goalProgress, goalTarget, goalPapers, goalSuggestions, safeUrl, draftTakeaway, shortAuthors, toPoints, tokens} from './research';
import {extractPaperDetails} from './pdf-import';
import {paperStack} from './stack';
import {syncRatings, loadSummaries, RATINGS_SETUP} from './ratings';
import {paperKeys, cleanRatings, summaryFor} from './ratings-core';
import {mergeExtractedFields} from './pdf-metadata';
import {Modal, Points, Stars, CommunityRatings, usePage, ShowMore} from './ui';
import {GroupsPage, FriendsPage, ShareDialog, AccountDetails, RequestToast} from './Groups';
import {ProjectsPage, ProjectChips} from './Projects';
import {PaperSearchSelect} from './PaperSearch';
import {Discover} from './Discover';
import {nextInGoal, suggestForGoal, similarityTo, percent, keywordTags} from './similarity';
import {projectsForPaper, paperMatches} from './projects-core';
import {syncProfile, syncShares, sharePaper, pendingRequests, loadSharedProjects, acceptInvite, loadGroupMeetings, loadMyProfile, GROUPS_SETUP} from './social';
import {MeetingReminder} from './Meeting';
import {dueReminders, untilText} from './meeting-core';
// The release shown in the app (package.json "version", injected by Vite).
const APP_VERSION=typeof __APP_VERSION__!=='undefined'?__APP_VERSION__:'dev';
const monthNow=()=>new Date().toISOString().slice(0,7);
const monthEnd=month=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
const daysUntil=date=>Math.ceil((new Date(date+'T23:59:59')-new Date())/86400000);
function goalPlan(goal,papers){
  const picked=goalPapers(goal,papers);
  // Next paper by abstract similarity (see similarity.js): within the checklist, the unread paper closest to
  // what's been read here (papers already in progress first); without one, the library paper closest to the goal.
  const pick=picked.length?nextInGoal(goal,picked,papers):suggestForGoal(goal,[],papers,1)[0]||null;
  const next=pick?.paper||null,reason=pick?{score:pick.score,shared:pick.shared,basis:pick.basis||'goal'}:null;
  const target=goalTarget(goal,papers),due=goal.due||monthEnd(goal.month),days=daysUntil(due),left=Math.max(target-goalProgress(goal,papers),0);
  const pace=left&&days>0?(left/Math.max(days/7,1)).toFixed(1).replace(/\.0$/,''):null;
  return {next,reason,due,days,left,pace,target,fromPicked:picked.length>0};
}
function Timeline({plan}){return <div className="goal-timeline"><span><Calendar size={13}/>due {plan.due}</span><span className={plan.left&&plan.days<0?'late':plan.left&&plan.days<=7?'soon':''}>{!plan.target?'no papers yet':!plan.left?'done':plan.days<0?`${-plan.days}d overdue`:plan.days===0?'due today':`${plan.days}d left`}</span>{plan.pace&&<span>~{plan.pace} papers/week</span>}</div>}
function NextPaper({plan,onOpen,onComplete,onAddToGoal,busy}){if(!plan.next)return <div className="goal-next empty-next"><span className="goal-next-label">next paper</span><p className="muted">{!plan.fromPicked?'No unread paper in your library matches this goal. Add papers to the goal below.':plan.left?'Every paper on this checklist is done.':'All papers finished.'}</p></div>;const p=plan.next;return <div className="goal-next"><span className="goal-next-label">next paper{!plan.fromPicked&&' (suggested)'}</span><button className="goal-next-title" onClick={()=>onOpen(p)}><FileText size={15}/><span><strong>{p.title}</strong><small>{[p.venue,p.year,p.status].filter(Boolean).join(' · ')}</small></span><ArrowUpRight size={15}/></button>{plan.reason&&<p className="goal-next-why">{p.status==='Reading'?'Already in progress':plan.fromPicked&&plan.reason.score<=0.01?'Next on this checklist':plan.reason.basis==='read'?"Closest to what you've read in this goal":plan.fromPicked?'Closest to the rest of this goal':'Closest to this goal'}{plan.reason.score>0.01&&<> · <b>{percent(plan.reason.score)}</b> match</>}{plan.reason.shared.length>0&&<> · {plan.reason.shared.join(', ')}</>}</p>}{plan.fromPicked?onComplete&&<button className="goal-next-done" disabled={busy} onClick={()=>onComplete(p)}><CheckSquare size={14}/>Tick off</button>:onAddToGoal&&<button className="goal-next-done" disabled={busy} onClick={()=>onAddToGoal(p)}><Plus size={14}/>Add to goal</button>}</div>}
const newPaper=(title,group)=>({...blankPaper(),id:crypto.randomUUID(),title:title.trim(),groups:group?[group]:[],addedAt:new Date().toISOString(),completedAt:null});
const blankPaper=()=>({title:'',ratings:{},authors:'',year:'',venue:'',status:'To read',groups:[],abstract:'',takeaway:'',methods:'',findings:'',limitations:'',notes:'',nextSteps:'',url:''});
const colors=['purple','blue','orange','green','pink','teal'];
function StarRating({value=0,onChange,label}){
 const [hover,setHover]=useState(0),shown=hover||value;
 return <span className="stars input" role="radiogroup" aria-label={label} onMouseLeave={()=>setHover(0)}>{[1,2,3,4,5].map(n=><button key={n} type="button" role="radio" aria-checked={value===n} aria-label={`${n} ${n===1?'star':'stars'}`} className={n<=shown?'on':''} onMouseEnter={()=>setHover(n)} onClick={()=>onChange(value===n?0:n)}><Star size={16} aria-hidden="true"/></button>)}</span>}
function Tag({children,index=0}) {return <span className={`tag ${colors[index%colors.length]}`}>{children}</span>}
function App(){
  const [openGoal,setOpenGoal]=useState(null),[data,setData]=useState({papers:[],goals:[]}),[user,setUser]=useState(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [theme,toggleTheme]=useTheme();
  const [page,setPage]=useState('Library'),[authError,setAuthError]=useState(''),[ratingSync,setRatingSync]=useState({state:'idle'}),[query,setQuery]=useState(''),[group,setGroup]=useState('All topics'),[status,setStatus]=useState('All papers'),[sort,setSort]=useState('Recently added'),[modal,setModal]=useState(null),[selected,setSelected]=useState(null),[mobile,setMobile]=useState(false);
  const generation=useRef(0), saving=useRef(false);
  const [sharesVersion,setSharesVersion]=useState(0),[myHandle,setMyHandle]=useState('');
  // Projects each paper belongs to (private ones from the library, shared ones from Supabase), for the project tags.
  const [sharedProjects,setSharedProjects]=useState([]),[openProject,setOpenProject]=useState(null);
  useEffect(()=>{setSharedProjects([]);if(!cloud||!user)return;let alive=true;loadSharedProjects().then(list=>{if(alive)setSharedProjects(list);}).catch(()=>{});return()=>{alive=false;};},[user?.id]);
  const allProjects=[...(data.projects||[]),...sharedProjects];
  // Invite links (?invite=…): kept across the Google sign-in round trip, then accepted once signed in.
  const [inviteToken,setInviteToken]=useState(()=>{try{const t=new URLSearchParams(location.search).get('invite');if(t){sessionStorage.setItem('papertrail-invite',t);const u=new URL(location.href);u.searchParams.delete('invite');history.replaceState(null,'',u.pathname+u.search+u.hash);}return cloud?sessionStorage.getItem('papertrail-invite')||'':'';}catch{return '';}});
  const [openGroup,setOpenGroup]=useState(null);
  useEffect(()=>{
    if(!inviteToken||!ready)return;
    if(!user){setModal('auth');return;}
    let alive=true;
    const done=()=>{sessionStorage.removeItem('papertrail-invite');setInviteToken('');};
    acceptInvite(inviteToken).then(r=>{
      if(!alive)return;done();
      const who=r.inviter||'your friend',place=r.kind==='group'?`the group “${r.name}”`:`the project “${r.name}”`;
      setNotice(r.kind==='friend'?`You and ${who} are now friends.`:r.joined?`You joined ${place} and are now friends with ${who}.`:`You and ${who} are now friends, but they can no longer add people to ${place}.`);
      if(r.kind==='group'){setOpenGroup({id:r.target,at:Date.now()});setPage('Groups');}
      else if(r.kind==='project'){setOpenProject({id:r.target,at:Date.now()});setPage('Projects');}
      else setPage('Friends');
    }).catch(e=>{if(!alive)return;done();setError(`This invite could not be accepted: ${e.message}`);});
    return()=>{alive=false;};
  },[inviteToken,ready,user?.id]);
  // Meeting reminders for groups (from Supabase) and projects (private or shared), 15 minutes ahead.
  const [groupMeetings,setGroupMeetings]=useState([]),[meetingsVersion,setMeetingsVersion]=useState(0),[reminders,setReminders]=useState([]);
  useEffect(()=>{
    setGroupMeetings([]);if(!cloud||!user)return;
    let alive=true;const load=()=>loadGroupMeetings().then(list=>{if(alive)setGroupMeetings(list);}).catch(()=>{});
    load();const timer=setInterval(load,5*60000);window.addEventListener('focus',load);
    return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',load);};
  },[user?.id,meetingsVersion]);
  const meetingItems=[...groupMeetings.map(g=>({id:g.id,name:g.name,meeting:g.meeting,kind:'group'})),...allProjects.filter(p=>p.meeting).map(p=>({id:p.id,name:p.title,meeting:p.meeting,kind:'project'}))];
  const meetingKey=JSON.stringify(meetingItems.map(i=>[i.id,i.meeting]));
  useEffect(()=>{
    const store='papertrail-reminded';
    const check=()=>{
      let seen;try{seen=new Set(JSON.parse(localStorage.getItem(store)||'[]'));}catch{seen=new Set();}
      const due=dueReminders(meetingItems,Date.now(),seen);
      if(!due.length)return;
      localStorage.setItem(store,JSON.stringify([...seen,...due.map(d=>d.key)].slice(-200)));
      setReminders(r=>[...r.filter(x=>!due.some(d=>d.group.id===x.item.id)),...due.map(d=>({item:d.group,meeting:d.group.meeting,start:d.start}))]);
      if(typeof Notification!=='undefined'&&Notification.permission==='granted')for(const d of due){try{new Notification(`${d.group.name} meets ${untilText(d.start)}`,{body:'Reminder from papertrail',tag:d.key});}catch{/* not allowed here */}}
    };
    check();const timer=setInterval(check,30000);return()=>clearInterval(timer);
  },[meetingKey]);
  const goToProject=p=>{setSelected(null);setModal(null);setOpenProject({id:p.id,at:Date.now()});setPage('Projects');setMobile(false);};
  // Friend requests: a badge on Friends, a bell in the top bar, and a pop-up when new ones arrive.
  const [requestCount,setRequestCount]=useState(0),[newRequests,setNewRequests]=useState([]),[requestsVersion,setRequestsVersion]=useState(0);
  useEffect(()=>{
    setRequestCount(0);setNewRequests([]);
    if(!cloud||!user)return;
    let alive=true;const key=`papertrail-seen-requests-${user.id}`;
    async function check(){
      try{
        const list=await pendingRequests(user.id);if(!alive)return;
        setRequestCount(list.length);
        let seen;try{seen=new Set(JSON.parse(localStorage.getItem(key)||'[]'));}catch{seen=new Set();}
        const fresh=list.filter(r=>!seen.has(r.key));
        if(fresh.length){setNewRequests(fresh);setRequestsVersion(v=>v+1);localStorage.setItem(key,JSON.stringify([...seen,...fresh.map(r=>r.key)].slice(-200)));}
      }catch{/* Groups not set up yet, or offline: try again later. */}
    }
    // No server push is configured, so check on load, every 30 s while the tab is visible, and on focus.
    check();
    const timer=setInterval(()=>{if(document.visibilityState==='visible')check();},30000);
    window.addEventListener('focus',check);
    return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',check);};
  },[user?.id]);
  useEffect(()=>{
    // Google/Supabase report sign-in failures (e.g. "access_denied" when cancelled) in the URL.
    const params=new URLSearchParams(location.search+'&'+location.hash.replace(/^#/,''));
    const message=params.get('error_description')||(params.get('error')&&`Sign-in failed: ${params.get('error')}`);
    if(message){setAuthError(message.replace(/\+/g,' '));history.replaceState(null,'',location.pathname);}
  },[]);
  /** Mirror this account's star ratings to the shared ratings table. Never blocks or fails a library save. */
  // Syncs run one at a time and always use the newest library, so a slow earlier sync
  // can never restore a rating that was just changed or removed.
  const syncChain=useRef(Promise.resolve()),latestLibrary=useRef(null);
  function publish(library,owner){
    if(!cloud||!owner)return Promise.resolve();
    latestLibrary.current={library,owner,version:generation.current};
    const run=syncChain.current.then(async()=>{
      const latest=latestLibrary.current;
      // After sign-out (or switching accounts) a pending sync must neither run nor report errors:
      // its requests would go out signed-out and be refused.
      const ended=()=>!latest||latest.owner.id!==owner.id||generation.current!==latest.version;
      if(ended())return;
      try{const count=await syncRatings(latest.library.papers,latest.owner);if(!ended())setRatingSync({state:'ok',count});}
      catch(e){if(ended())return;setRatingSync({state:'error',message:e.message});if(e.message!==RATINGS_SETUP)setError(`Star ratings could not be shared: ${e.message}`);}
      if(ended())return;
      // Keep papers shared with groups in step with edits and deletions.
      try{await syncShares(latest.library.papers,latest.owner);}
      catch(e){if(!ended()&&e.message!==GROUPS_SETUP)setError(`Group copies could not be updated: ${e.message}`);}
    });
    syncChain.current=run.catch(()=>{});
    return run;
  }
  useEffect(() => {
    let alive = true;
    let activeIdentity; // undefined until INITIAL_SESSION (including local mode).
    function acceptSession(nextUser) {
      if (!alive) return;
      const identity = nextUser?.id || null;
      if (identity === activeIdentity) {
        // Reconfirming the same session on tab focus must preserve unsaved work.
        setUser(nextUser);
        return;
      }
      activeIdentity = identity;
      const version = ++generation.current;
      setReady(false);
      setUser(nextUser);
      setSelected(null);
      setModal(null);
      setData({papers: [], goals: []});
      // Defer database calls until Supabase releases its auth callback lock.
      setTimeout(async () => {
        if (!alive || generation.current !== version) return;
        try {
          const next = await loadLibrary(nextUser);
          if (alive && generation.current === version) {
            setData(next);
            setReady(true);
            if (nextUser) { syncProfile().then(() => loadMyProfile(nextUser.id)).then(p => { if (alive && generation.current === version) setMyHandle(p?.handle || ''); }).catch(() => {}); publish(next, nextUser); }
            setError('');
          }
        } catch (error) {
          if (alive && generation.current === version) setError(error.message);
        }
      }, 0);
    }
    if (!cloud) {
      acceptSession(null);
      return () => { alive = false; };
    }
    const {data: listener} = cloud.auth.onAuthStateChange((event, session) => {
      if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
        acceptSession(session?.user || null);
      }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  async function persist(next){if(saving.current)throw new Error('Please wait for the current save to finish.');saving.current=true;setBusy(true);const version=generation.current;try{await saveLibrary(next,user);if(generation.current===version){setData(next);
    // Ratings and group copies depend only on papers: skip those syncs for project or goal edits.
    if(next.papers!==data.papers)await publish(next,user);}}finally{saving.current=false;setBusy(false);}}
  async function run(fn){setError('');try{await fn();}catch(e){setError(e.message||'Something went wrong. Please try again.');}}
  const groups=[...new Set(data.papers.flatMap(p=>p.groups))].sort();
  const filtered=data.papers.filter(p=>(status==='All papers'||p.status===status)&&(group==='All topics'||p.groups.includes(group))&&[p.title,p.authors,p.abstract,p.takeaway,p.notes,...p.groups].join(' ').toLowerCase().includes(query.toLowerCase())).sort((a,b)=>sort==='Title A–Z'?a.title.localeCompare(b.title):String(b.addedAt).localeCompare(String(a.addedAt)));
  const [libShown,moreLib]=usePage(`${query}|${status}|${group}|${sort}`);
  const read=data.papers.filter(p=>p.status==='Read'), reading=data.papers.filter(p=>p.status==='Reading');
  const currentGoals=data.goals.filter(g=>g.month===monthNow());
  function exportData(){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='papertrail-library.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function savePaper(paper,file,shareTo){let uploaded,committed=false;try{if(file)uploaded=await uploadPdf(file,user);const next={...paper,id:paper.id||crypto.randomUUID(),addedAt:paper.addedAt||new Date().toISOString(),completedAt:paper.status==='Read'?(paper.completedAt||new Date().toISOString()):null,file:uploaded||paper.file};await persist({...data,papers:paper.id?data.papers.map(p=>p.id===paper.id?next:p):[next,...data.papers]});committed=true;setModal(null);if(shareTo){try{await sharePaper(shareTo,next);setSharesVersion(v=>v+1);setNotice('Paper added to your library and shared with the group.');}catch(e){setNotice(`Paper added to your library, but it could not be shared: ${e.message}`);}}else setSelected(next);if(uploaded&&paper.file){try{await removePdf(paper.file);}catch{setNotice("Paper saved. The old PDF could not be removed from storage.");}}}catch(e){if(uploaded&&!committed){try{await removePdf(uploaded);}catch{setNotice('The upload could not be cleaned up after the failed save.');}}throw e;}}
  async function openPdf(file){const url=await pdfUrl(file);const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.click();if(file.local)setTimeout(()=>URL.revokeObjectURL(url),60000);}
  function paperCard(p,index){const inProjects=projectsForPaper(p,allProjects);return <div key={p.id} className={inProjects.length?'card-wrap has-projects':'card-wrap'}><button className="paper-card" onClick={()=>setSelected(p)}><div className="card-top"><span className={`paper-icon ${colors[index%colors.length]}`}><FileText size={21}/></span><span className={`status ${p.status.replace(' ','-').toLowerCase()}`}><i/>{p.status}</span></div><div className="paper-meta">{p.venue||'RESEARCH PAPER'} <span>·</span> {p.year}</div><h3>{p.title}</h3><p className="authors">{shortAuthors(p.authors)||'Author not added'}</p><p className="takeaway">{p.takeaway||'Add a short takeaway to make this paper easy to revisit.'}</p><div className="tags">{p.groups.slice(0,2).map((g,i)=><Tag key={g} index={groups.indexOf(g)}>{g}{p.ratings?.[g]?<span className="tag-stars"> ★{p.ratings[g]}</span>:null}</Tag>)}{p.groups.length>2&&<Tag>+{p.groups.length-2}</Tag>}</div><div className="card-bottom"><span><FileText size={13}/>{p.file?'Annotated PDF':p.sample?'Example notes':'Reading notes'}</span><ArrowUpRight size={17}/></div></button><ProjectChips projects={inProjects} onOpen={goToProject}/></div>}
  return <div className="app-shell"><aside className={`sidebar ${mobile?'visible':''}`}><a href="#" className="brand" onClick={()=>setPage('Library')}><span className="brand-mark">~/</span>papertrail<span className="brand-cursor" aria-hidden="true"/><span className="brand-version" title={`papertrail ${APP_VERSION}`}>v{APP_VERSION.replace(/\.0$/,'')}</span></a><div className="workspace-label">// workspace</div><nav>{[['Library',LayoutGrid],['Mind map',Network],['Reading goals',Target],['Projects',FolderKanban],['Discover',Search],['Groups',Users],['Friends',UserPlus]].map(([name,Icon])=><button key={name} className={page===name?'nav-item active':'nav-item'} onClick={()=>{setPage(name);setMobile(false);}}><Icon size={19}/>{name}{name==='Library'&&<span className="nav-count">{data.papers.length}</span>}{name==='Friends'&&requestCount>0&&<span className="nav-badge" aria-label={`${requestCount} pending friend ${requestCount===1?'request':'requests'}`}>{requestCount}</span>}</button>)}</nav><div className="topic-heading">// topics <Hash size={13}/></div><div className="topic-nav">{groups.slice(0,8).map((g,i)=><button key={g} onClick={()=>{setGroup(g);setPage('Library');setMobile(false);}} className={group===g?'chosen':''}><i className={colors[i%colors.length]}/><span>{g}</span><small>{data.papers.filter(p=>p.groups.includes(g)).length}</small></button>)}{!groups.length&&<p className="muted">no topics yet</p>}</div><div className="sidebar-bottom"><button className="nav-item" onClick={()=>setPage('Settings')}><Settings size={18}/>Settings & imports</button><button className="profile" onClick={()=>setModal('auth')}><span className="avatar">{user?user.email[0].toUpperCase():'R'}</span><span className="profile-text"><strong>{user?(myHandle?`@${myHandle}`:user.email.split('@')[0]):'Research workspace'}</strong><small title={user?.email}>{user?user.email:'local · this device'}</small></span><ChevronDown size={15}/></button></div></aside>
  <div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-toggle" aria-label="Toggle navigation" onClick={()=>setMobile(!mobile)}><Menu size={20}/></button><span>~</span><span>/</span><span>papertrail</span><span>/</span><strong>{page.toLowerCase().replace(/ & imports/,'').replace(/ /g,'-')}</strong></div><div className="topbar-right"><button className="icon-button theme-toggle" aria-label={theme==='dark'?'Switch to light mode':'Switch to dark mode'} title={theme==='dark'?'Light mode':'Dark mode'} onClick={toggleTheme}>{theme==='dark'?<Sun size={17}/>:<Moon size={17}/>}</button>{user&&cloud&&<button className={requestCount?'icon-button bell has-new':'icon-button bell'} aria-label={requestCount?`${requestCount} pending friend ${requestCount===1?'request':'requests'}`:'No pending friend requests'} title={requestCount?'Friend requests waiting':'No friend requests'} onClick={()=>{setPage('Friends');setNewRequests([]);}}><Bell size={17}/>{requestCount>0&&<span className="bell-dot">{requestCount}</span>}</button>}<span className="storage-status"><i/>{user?'cloud: connected':'storage: local'}</span>{user?<button className="text-button" onClick={()=>run(()=>cloud.auth.signOut().then(({error})=>{if(error)throw error;}))}><LogOut size={15}/>Sign out</button>:<button className="text-button" onClick={()=>setModal('auth')}>Log in <ArrowUpRight size={15}/></button>}</div></header>
  <main>{authError&&<div className="alert error" role="alert">Google sign-in did not complete: {authError}<button aria-label="Dismiss sign-in error" onClick={()=>setAuthError('')}><X size={16}/></button></div>}{error&&<div className="alert error" role="alert">{error}<button aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}{notice&&<div className="alert" role="status">{notice}<button aria-label="Dismiss message" onClick={()=>setNotice('')}><X size={16}/></button></div>}
  <div className="page-heading"><div><div className="eyebrow">{monthNow()} · {data.papers.length} papers · {read.length} read</div><h1>{page==='Library'?'library':page==='Mind map'?'mind-map':page==='Reading goals'?'goals':page==='Discover'?'discover':page==='Groups'?'groups':page==='Friends'?'friends':page==='Projects'?'projects':'settings'}</h1><p>{page==='Library'?'Papers, notes, and reading status.':page==='Mind map'?'Your topics as circles, linked by the papers they share. Drag them around.':page==='Reading goals'?'Monthly reading targets and progress.':page==='Discover'?'Similar papers in your library and in OpenAlex, plus citations and references.':page==='Groups'?'Reading groups and the papers you share with them.':page==='Friends'?'Your user ID, friend requests, and friends.':page==='Projects'?'Research projects: workflow, linked papers and decks, and dated snapshots.':'Account, imports, and backups.'}</p></div>{page==='Library'&&<button className="primary" disabled={!ready||busy} onClick={()=>setModal('add')}><Plus size={17}/>Add paper</button>}{page==='Reading goals'&&<button className="primary" disabled={!ready||busy} onClick={()=>setModal('goal')}><Plus size={17}/>Set a goal</button>}</div>
  {!ready?<div className="empty"><BookOpen/><h3>{error?'Library could not be loaded':'Opening your library…'}</h3>{error&&<button onClick={()=>location.reload()}>Try again</button>}</div>:<>
  {page==='Library'&&<><section className="stats"><Stat icon={Library} label="total" value={data.papers.length} detail="papers in library"/><Stat icon={Check} label="read" value={read.length} detail={`${reading.length} in progress`} color="green"/><Stat icon={Layers} label="topics" value={groups.length} detail="distinct groups" color="orange"/>{currentGoals[0]?<Stat icon={Target} label="monthly goal" value={`${goalProgress(currentGoals[0],data.papers)}/${goalTarget(currentGoals[0],data.papers)}`} detail={currentGoals[0].title} color="purple" progress={[goalProgress(currentGoals[0],data.papers),goalTarget(currentGoals[0],data.papers)]} onClick={()=>setPage('Reading goals')}/>:<Stat icon={Target} label="this month" value={read.filter(p=>p.completedAt?.slice(0,7)===monthNow()).length} detail="no goal set" color="purple"/>}</section>
  <div className="library-layout"><section className="library-main"><div className="section-heading"><h2>papers <span>[{filtered.length}/{data.papers.length}]</span></h2><span className="subtle">sort: {sort.toLowerCase()}</span></div><div className="library-controls"><label className="search"><Search size={17}/><input aria-label="Search library" placeholder="grep title, authors, notes…" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="Clear search" onClick={()=>setQuery('')}><X size={14}/></button>}</label><select aria-label="Filter topics" value={group} onChange={e=>setGroup(e.target.value)}><option>All topics</option>{groups.map(g=><option key={g}>{g}</option>)}</select></div><div className="tabs-row"><div className="tabs">{['All papers','To read','Reading','Read'].map(s=><button key={s} className={status===s?'selected':''} onClick={()=>setStatus(s)}>{s}</button>)}</div><select aria-label="Sort papers" className="sort" value={sort} onChange={e=>setSort(e.target.value)}><option>Recently added</option><option>Title A–Z</option></select></div>{filtered.length?<><div className="paper-grid">{filtered.slice(0,libShown).map(paperCard)}</div><ShowMore shown={libShown} total={filtered.length} hint="Search or pick a topic to narrow it down." onMore={moreLib}/></>:<div className="empty"><BookOpen size={32}/><h3>{data.papers.length?'No papers match these filters':'Library is empty'}</h3><p>{data.papers.length?'Try another search or topic.':'Add a paper to get started.'}</p><button onClick={()=>{setQuery('');setGroup('All topics');setStatus('All papers');if(!data.papers.length)setModal('add');}}>{data.papers.length?'Reset filters':'Add your first paper'}</button></div>}</section>
  <aside className="right-rail"><div className="goal-panel"><div className="panel-title"><span><Target size={15}/>monthly goal</span><button className="icon-button" aria-label="Edit monthly goals" onClick={()=>setPage('Reading goals')}><ArrowUpRight size={17}/></button></div>{currentGoals[0]?<GoalCompact goal={currentGoals[0]} papers={data.papers} onOpen={setSelected}/>:<><h3>No goal for {monthNow()}.</h3><p>Set a target number of papers for this month.</p><button className="text-button accent" onClick={()=>setModal('goal')}>set goal <ArrowRight size={15}/></button></>}</div><div className="next-panel"><div className="panel-title"><span><Activity size={15}/>in progress</span></div>{reading.length?reading.slice(0,2).map(p=><button className="next-paper" key={p.id} onClick={()=>setSelected(p)}><span className="mini-paper"><FileText size={20}/></span><span><strong>{p.title}</strong><small>{p.groups[0]}</small></span><ArrowUpRight size={16}/></button>):<p className="muted">Nothing in progress. Papers marked “Reading” show up here.</p>}<button className="text-button accent" onClick={()=>setPage('Discover')}>discover related <ArrowRight size={15}/></button></div><StackReport papers={data.papers} compact/><div className="import-panel"><span className="import-icon"><Upload size={21}/></span><h3>Import annotated PDF</h3><p>Export a PDF from Notability and attach it to a paper.</p><button onClick={()=>setModal('notability')}>Import from Notability <ArrowUpRight size={15}/></button></div></aside></div><div className="page-footer"><span><Terminal size={13}/> papertrail v{APP_VERSION} · {user?'cloud':'local'} storage</span>{data.papers.some(p=>p.sample)&&<span>Example library · replace with your own papers</span>}</div></>}
  {page==='Reading goals'&&<><StackReport papers={data.papers}/><GoalList goals={data.goals} papers={data.papers} openId={openGoal} render={g=><GoalBoard embedded key={g.id} goal={g} papers={data.papers} busy={busy} onDelete={()=>run(()=>persist({...data,goals:data.goals.filter(x=>x.id!==g.id)}))} onEdit={()=>setModal({goal:g})} onOpen={setSelected} onComplete={p=>setModal({edit:{...p,status:'Read'},complete:true})} onAddExisting={p=>run(()=>{const ids=[...goalPapers(g,data.papers).map(x=>x.id),p.id];return persist({...data,goals:data.goals.map(x=>x.id===g.id?{...x,paperIds:ids,target:ids.length}:x)});})} onAdd={title=>run(()=>{const paper=newPaper(title,g.group);return persist({...data,papers:[paper,...data.papers],goals:data.goals.map(x=>x.id===g.id?{...x,paperIds:[...goalPapers(x,data.papers).map(p=>p.id),paper.id],target:goalPapers(x,data.papers).length+1}:x)});})} onUndo={p=>run(()=>persist({...data,papers:data.papers.map(x=>x.id===p.id?{...x,status:'Reading',completedAt:null}:x)}))}/>}/><section className="suggestion-section"><h2><Hash size={17}/> suggested goals</h2><p>Generated from your library.</p>{goalSuggestions(data.papers).map(s=><div className="suggestion" key={s}><Check size={17}/>{s}</div>)}</section></>}
  {page==='Projects'&&<ProjectsPage openRequest={openProject} onSharedProjects={setSharedProjects} user={user} onLogin={()=>setModal('auth')} onAddPaper={ref=>setModal({edit:{...blankPaper(),title:ref.title||'',authors:ref.authors||'',year:ref.year||'',venue:ref.venue||'',url:ref.url||''}})} projects={data.projects||[]} papers={data.papers} busy={busy} onSave={projects=>persist({...data,projects})} onOpenPaper={setSelected}/>}
  {page==='Friends'&&<FriendsPage library={data.papers} onHandle={setMyHandle} requestsVersion={requestsVersion} onIncoming={setRequestCount} user={user} onLogin={()=>setModal('auth')}/>}
  {page==='Groups'&&<GroupsPage onMeetingsChanged={()=>setMeetingsVersion(v=>v+1)} openGroup={openGroup} user={user} library={data.papers} onLogin={()=>setModal('auth')} onFriends={()=>setPage('Friends')} sharesVersion={sharesVersion} onNewPaper={groupId=>setModal({edit:blankPaper(),shareTo:groupId})} onAddPaper={p=>setModal({edit:{...blankPaper(),title:p.title||'',authors:p.authors||'',year:p.year||'',venue:p.venue||'',url:p.url||'',abstract:p.abstract||'',groups:p.topics||[]}})}/>}
  {page==='Mind map'&&<MindMap papers={data.papers} onOpenPaper={setSelected} onTopic={name=>{setGroup(groups.find(g=>g.toLowerCase()===name.toLowerCase())||name);setStatus('All papers');setQuery('');setPage('Library');}}/>}
  {page==='Discover'&&<Discover papers={data.papers} onOpen={setSelected} onAdd={p=>{setSelected(null);setModal({edit:{...blankPaper(),...p}});}}/>}
  {page==='Settings'&&<div className="settings-grid"><section className="settings-card"><h2>About</h2><p>papertrail <b>v{APP_VERSION}</b>. See CHANGELOG.md in the repository for what changed.</p></section><section className="settings-card"><h2>Account & sync</h2><p>{user?`Signed in as ${user.email}. Your library and PDFs are private to your account.`:'Your local workspace stays in this browser. Sign in to keep a separate private library across devices.'}</p><button className="primary" onClick={()=>setModal('auth')}>{user?'Account details':'Log in / Sign up'}</button>{user&&ratingSync.state==='error'&&<p className="muted">{ratingSync.message}</p>}{user&&ratingSync.state==='ok'&&<p className="muted">{ratingSync.count} topic {ratingSync.count===1?'rating':'ratings'} shared anonymously as community averages.</p>}{!cloud&&<p className="muted">Cloud accounts need the Supabase configuration described in README.md.</p>}</section><section className="settings-card"><h2>Notability imports</h2><p>Export a note as PDF, or select PDF in Notability’s third-party backup settings. Upload that file when adding or editing a paper.</p><button onClick={()=>setModal('notability')}>View import guide <ArrowUpRight size={16}/></button></section><section className="settings-card"><h2>Export your library</h2><p>Download paper metadata, summaries, and goals as JSON. PDF files are separate; keep the original exports as your file backup.</p><button onClick={exportData}><Download size={16}/>Export JSON</button></section><section className="settings-card"><h2>Example data</h2><p>Remove the example papers and example goal. Your own papers and files stay in your library.</p><button disabled={busy||!data.papers.some(p=>p.sample)} onClick={()=>run(()=>persist({...data,papers:data.papers.filter(p=>!p.sample),goals:data.goals.filter(g=>g.id!=='sample-goal')}))}><Trash2 size={16}/>Remove examples</button></section></div>}
  </>}
  </main></div>
  {modal==='auth'&&<AuthModal invited={!!inviteToken&&!user} user={user} onClose={()=>setModal(null)} stats={{papers:data.papers.length,read:read.length,projects:allProjects.length}} onFriends={()=>{setModal(null);setPage('Friends');}} onSignOut={()=>{setModal(null);run(()=>cloud.auth.signOut().then(({error})=>{if(error)throw error;}));}}/>}
  <MeetingReminder items={reminders} onClose={()=>setReminders([])} onOpen={item=>{setReminders([]);if(item.kind==='group'){setOpenGroup({id:item.id,at:Date.now()});setPage('Groups');setMobile(false);}else goToProject({id:item.id});}}/>
  <RequestToast requests={newRequests} onView={()=>{setNewRequests([]);setPage('Friends');setMobile(false);}} onClose={()=>setNewRequests([])}/>
  {modal==='notability'&&<Modal title="Import from Notability" onClose={()=>setModal(null)}><div className="modal-body prose"><div className="import-icon"><Upload size={25}/></div><p>Your annotated PDF stays attached to its paper, ready to revisit alongside your summary.</p><ol><li>Open your paper in Notability and use its export options to save a <strong>PDF</strong>.</li><li>Alternatively, enable <strong>Connected Services → Auto-Backup / Third-Party Backup</strong>, choose a provider, and select PDF as the file format.</li><li>Choose <strong>Add paper</strong> here and attach the exported PDF (up to 25 MB).</li></ol><p>PDF annotations are preserved in the uploaded file. Handwritten notes are not automatically transcribed. Direct account sync is not implemented.</p><a href="https://support.gingerlabs.com/en-us/articles/16300117-auto-backup-third-party-backup-guide" target="_blank" rel="noreferrer">Notability’s official backup guide ↗</a><div className="modal-actions"><button className="primary" onClick={()=>setModal('add')}>Add a paper <Plus size={16}/></button></div></div></Modal>}
  {(modal==='add'||modal?.edit)&&<PaperForm initial={modal?.edit||blankPaper()} complete={!!modal?.complete} library={data.papers} onClose={()=>setModal(null)} onSave={(p,f)=>savePaper(p,f,modal?.shareTo)}/>}
  {(modal==='goal'||modal?.goal)&&<GoalForm initial={modal?.goal} groups={groups} papers={data.papers} onClose={()=>setModal(null)} onSave={async(goal,added=[])=>{const ids=new Set(goal.paperIds);const tag=p=>goal.group&&ids.has(p.id)&&!p.groups.includes(goal.group)?{...p,groups:[...p.groups,goal.group]}:p;await persist({...data,papers:[...added.filter(p=>ids.has(p.id)),...data.papers].map(tag),goals:modal?.goal?data.goals.map(g=>g.id===goal.id?goal:g):[...data.goals,goal]});setOpenGoal({id:goal.id});setModal(null);}}/>}
  {selected&&!modal&&<Modal title="Paper notes" wide onClose={()=>setSelected(null)}><div className="modal-body detail"><div className="paper-meta">{selected.venue} · {selected.year}{selected.sample?' · EXAMPLE SUMMARY':''}</div><h2>{selected.title}</h2><p>{shortAuthors(selected.authors)}</p><div className="tags">{selected.groups.map((g,i)=><Tag key={g} index={i}>{g}</Tag>)}<label className={`status status-select ${selected.status.replace(' ','-').toLowerCase()}`}><i/><select aria-label="Reading status" value={selected.status} disabled={busy} onChange={e=>{const status=e.target.value;run(async()=>{const next={...selected,status,completedAt:status==='Read'?(selected.completedAt||new Date().toISOString()):null};await persist({...data,papers:data.papers.map(p=>p.id===next.id?next:p)});setSelected(next);});}}>{['To read','Reading','Read'].map(s=><option key={s} value={s}>{s}</option>)}</select><ChevronDown size={12} aria-hidden="true"/></label></div>{Object.keys(cleanRatings(selected.ratings,selected.groups)).length>0&&<div className="my-ratings"><span className="community-label">your relevance ratings</span>{Object.entries(cleanRatings(selected.ratings,selected.groups)).map(([g,n])=><span key={g} className="community-row"><span className="community-topic">{g}</span><Stars value={n}/><b>{n}/5</b></span>)}</div>}{projectsForPaper(selected,allProjects).length>0&&<div className="detail-projects"><span className="community-label">in projects</span><ProjectChips inline projects={projectsForPaper(selected,allProjects)} onOpen={goToProject}/></div>}<div className="detail-actions"><button onClick={()=>setModal({edit:selected})}><Pencil size={15}/>Edit notes</button>{selected.file&&<button onClick={()=>run(()=>openPdf(selected.file))}><FileText size={15}/>Open annotated PDF</button>}{safeUrl(selected.url)&&<a className="button" href={safeUrl(selected.url)} target="_blank" rel="noreferrer">Original paper <ArrowUpRight size={15}/></a>}{user&&<button onClick={()=>setModal({share:selected})}><Share2 size={15}/>Share with a group</button>}</div><div className="takeaway-box"><span>// takeaway</span><p>{selected.takeaway||'Capture the central idea in one or two sentences.'}</p></div><div className="summary-grid">{[['methods','Methods'],['findings','Key findings'],['limitations','Limitations'],['nextSteps','Where this leads']].map(([key,label])=><section key={key}><h3>{label}</h3><Points text={selected[key]}/></section>)}</div>{selected.abstract&&<section className="paper-abstract"><h3>Abstract</h3><p className="preserve">{selected.abstract}</p></section>}<h3>Your reading notes</h3><p className="preserve">{selected.notes||'Add your observations, questions, and page references.'}</p><h3>Connected in your library</h3>{relatedPapers(selected,data.papers).map(p=><button className="related" key={p.id} onClick={()=>setSelected(p)}>{p.title}<ArrowUpRight size={16}/></button>)}{!relatedPapers(selected,data.papers).length&&<p className="muted">Add more papers and topic groups to reveal connections.</p>}<div className="modal-actions"><button className="danger" disabled={busy} onClick={()=>setModal({delete:selected})}><Trash2 size={15}/>Delete paper</button><button onClick={()=>{setPage('Discover');setSelected(null);}}>Discover more papers <ArrowRight size={15}/></button></div></div></Modal>}
  {modal?.share&&<ShareDialog paper={modal.share} user={user} onClose={()=>setModal(null)}/>}
  {modal?.delete&&<Modal title="Delete this paper?" onClose={()=>setModal(null)}><div className="modal-body"><p>Remove “{modal.delete.title}” and its attached PDF from this library?</p><div className="modal-actions"><button onClick={()=>setModal(null)}>Keep paper</button><button className="danger" disabled={busy} onClick={()=>run(async()=>{const paper=modal.delete;await persist({...data,papers:data.papers.filter(p=>p.id!==paper.id),goals:data.goals.map(g=>g.paperIds?.includes(paper.id)?{...g,paperIds:g.paperIds.filter(id=>id!==paper.id)}:g)});setSelected(null);setModal(null);await removePdf(paper.file);})}>Delete paper</button></div></div></Modal>}
  </div>;
}
function Stat({icon:Icon,label,value,detail,color='blue',progress,onClick}){const body=<><div className="stat-label">{label}<span className={`stat-icon ${color}`}><Icon size={17}/></span></div><strong>{value}</strong><p>{detail}</p>{progress&&<progress aria-label={`${label} progress`} max={Math.max(progress[1],1)} value={Math.min(progress[0],progress[1])}/>}</>;return onClick?<button className="stat stat-link" onClick={onClick}>{body}</button>:<div className="stat">{body}</div>}
function GoalCompact({goal,papers,onOpen}){const count=goalProgress(goal,papers),target=goalTarget(goal,papers);return <><h3>{goal.title}</h3><div className="goal-count"><strong>{count}<span> / {target}</span></strong><span>papers read</span></div><progress max={Math.max(target,1)} value={Math.min(count,target)}/><div className="goal-caption"><span>{target?`${Math.round(Math.min(count/target,1)*100)}% complete`:'no papers yet'}</span><span>{target?`${Math.max(target-count,0)} to go`:'add papers →'}</span></div>{onOpen&&<><Timeline plan={goalPlan(goal,papers)}/><NextPaper plan={goalPlan(goal,papers)} onOpen={onOpen}/></>}</>}
function StackReport({papers,compact=false}){
 const s=paperStack(papers);
 const lines=s.pages?[
   <>You've read <b>{s.papers}</b> {s.papers===1?'paper':'papers'} ≈ <b>{s.pages}</b> A4 pages{s.estimated?' (some estimated)':''}. Stacked, that's <b>{s.height}</b>{s.passed?<> — officially taller than <b>{s.passed}</b></>:''}.</>,
   <><b>{s.moon}</b> of the way to the Moon 🌕. NASA has been notified.</>,
   s.next&&<>~<b>{s.papersToNext}</b> more {s.papersToNext===1?'paper':'papers'} until your pile out-towers <b>{s.next}</b>.</>,
   <>≈ <b>{s.words.toLocaleString()}</b> words, or <b>{s.gatsbys}</b>× The Great Gatsby. Fitzgerald could never.</>,
   <>You've consumed <b>{s.tree}</b> of a tree. 🌳 It forgives you.</>,
   s.queued>0&&<><b>{s.queuedPages}</b> pages ({s.queuedHeight}) of unread guilt still in the queue.</>,
 ].filter(Boolean):[<>0 pages read. Your stack is currently 0 mm tall: the same height as an ant lying down. Tick off a paper to start climbing.</>,s.queued>0&&<><b>{s.queued}</b> papers ({s.queuedHeight}) waiting in the queue.</>].filter(Boolean);
 if(compact)return <div className="next-panel stack-report compact"><div className="panel-title"><span><Layers size={15}/>stack report</span></div><p>{lines[0]}</p><p>{lines[1]}</p></div>;
 return <section className="stack-report"><div className="stack-visual" aria-hidden="true"><div className="stack-bar"><i style={{height:`${Math.min(100,Math.max(4,Math.log10(1+s.mm)/Math.log10(1+384400e6)*100))}%`}}/></div><span>🌕</span></div><div><div className="eyebrow">$ wc --pages ~/papertrail/read</div><h2>{s.pages} pages · {s.height} tall</h2><ul>{lines.map((l,i)=><li key={i}>{l}</li>)}</ul></div></section>}
const GOALS_SHOWN=10;
/** Reading goals as tiles, newest month first; a tile expands in place into its full board. First 10 shown, search for the rest. */
function GoalList({goals,papers,openId,render}){
 const [open,setOpen]=useState(()=>new Set()),[query,setQuery]=useState('');
 // A goal just created or edited opens by itself, so its checklist is right there.
 useEffect(()=>{if(openId)setOpen(prev=>new Set(prev).add(openId.id));},[openId]);
 const toggle=id=>setOpen(prev=>{const next=new Set(prev);next.has(id)?next.delete(id):next.add(id);return next;});
 if(!goals.length)return <div className="goal-boards"><div className="empty">No goals yet. Set one and pick the papers you want to finish.</div></div>;
 const sorted=[...goals].sort((a,b)=>b.month.localeCompare(a.month));
 const matches=sorted.filter(g=>paperMatches({title:g.title,venue:g.group,year:g.month,groups:goalPapers(g,papers).map(p=>p.title)},query));
 const shown=matches.slice(0,GOALS_SHOWN);
 return <div className="goal-boards">
  {goals.length>GOALS_SHOWN&&<label className="search goal-search"><Search size={16}/><input aria-label="Search goals" placeholder="search goals by name, topic, month or paper… (partial words work)" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  {matches.length>GOALS_SHOWN?<p className="muted small goal-more" role="status">Showing the first {GOALS_SHOWN} of {matches.length} goals. Search to find the others.</p>:query&&<p className="muted small goal-more" role="status">{matches.length?`${matches.length} of ${goals.length} goals match`:`No goals match “${query}”.`}</p>}
  <div className="goal-tile-list">{shown.map(g=>{const isOpen=open.has(g.id),count=goalProgress(g,papers),target=goalTarget(g,papers),plan=goalPlan(g,papers);return <div key={g.id} className={isOpen?'goal-item open':'goal-item'}>
   <button className="goal-summary" aria-expanded={isOpen} aria-label={`${g.title}: ${count} of ${target} read`} onClick={()=>toggle(g.id)}>
    <span className="goal-summary-top"><span className="eyebrow">{g.month}{g.group&&` · ${g.group}`}</span><ChevronDown size={15} className="goal-chevron" aria-hidden="true"/></span>
    <strong>{g.title}</strong>
    <progress max={Math.max(target,1)} value={Math.min(count,target)}/>
    <span className="goal-summary-meta"><span><b>{count}/{target}</b> read</span><span className={plan.left&&plan.days<0?'late':plan.left&&plan.days<=7?'soon':''}>{!target?'no papers yet':!plan.left?'done':plan.days<0?`${-plan.days}d overdue`:`due ${plan.due}`}</span></span>
   </button>
   {isOpen&&render(g)}
  </div>;})}</div>
 </div>;
}
function GoalBoard({goal,papers,busy,onDelete,onEdit,onOpen,onComplete,onUndo,onAdd,onAddExisting,embedded=false}){
 const [draft,setDraft]=useState(''),[tilesShown,moreTiles]=usePage(goal.id);
 const plan=goalPlan(goal,papers),picked=goalPapers(goal,papers),count=goalProgress(goal,papers),target=goalTarget(goal,papers),pct=target?Math.round(Math.min(count/target,1)*100):0;
 const ordered=[...picked].sort((a,b)=>(a.status==='Read')-(b.status==='Read'));
 return <section className="goal-panel goal-board"><div className="goal-board-head"><div><div className="eyebrow">{goal.month}{goal.group&&` · ${goal.group}`}{picked.length?` · ${picked.length} papers`:goal.paperIds?.length?' · no papers yet':' · topic goal'}</div>{!embedded&&<h2>{goal.title}</h2>}</div><div className="goal-board-actions"><button disabled={busy} onClick={onEdit}><Pencil size={14}/>{picked.length?'Edit papers':'Pick papers'}</button><button className="icon-button" disabled={busy} aria-label={`Delete ${goal.title}`} onClick={onDelete}><Trash2 size={16}/></button></div></div>
 <div className="goal-meter"><progress aria-label={`${goal.title} progress`} max={Math.max(target,1)} value={Math.min(count,target)}/><span className="goal-meter-text"><strong>{count}/{target}</strong> · {pct}% complete</span></div><Timeline plan={plan}/><NextPaper plan={plan} busy={busy} onOpen={onOpen} onComplete={onComplete} onAddToGoal={onAddExisting}/>
 {(()=>{const ideas=suggestForGoal(goal,picked,papers,4).filter(s=>s.paper.id!==plan.next?.id).slice(0,3);return ideas.length>0&&onAddExisting&&<div className="goal-suggest"><div className="tiles-label">suggested to add · similar abstracts in your library</div><ul>{ideas.map(s=><li key={s.paper.id}><button className="goal-suggest-title" onClick={()=>onOpen(s.paper)}><strong>{s.paper.title}</strong><small><b>{percent(s.score)}</b> match{s.shared.length?` · ${s.shared.join(', ')}`:''}</small></button><button disabled={busy} aria-label={`Add ${s.paper.title} to ${goal.title}`} onClick={()=>onAddExisting(s.paper)}><Plus size={14}/>Add to goal</button></li>)}</ul></div>;})()}
 {picked.length?<><div className="tiles-label">checklist</div><div className="goal-tiles">{ordered.slice(0,tilesShown).map(p=>{const done=p.status==='Read';return <div key={p.id} className={`goal-tile ${done?'done':''}`}><button className="goal-check" disabled={busy} aria-label={done?`Reopen ${p.title}`:`Complete ${p.title}`} title={done?'Mark as not done':'Tick off: attach annotated PDF and summary'} onClick={()=>done?onUndo(p):onComplete(p)}>{done?<CheckSquare size={20}/>:<Square size={20}/>}</button><button className="goal-tile-body" onClick={()=>onOpen(p)}><span className="paper-meta">{[p.venue,p.year].filter(Boolean).join(' · ')||'new paper'}</span><strong>{p.title}</strong><span className="goal-tile-checks"><span className={p.file?'ok':''}>{p.file?'✓':'○'} pdf</span><span className={p.takeaway?'ok':''}>{p.takeaway?'✓':'○'} summary</span><span className={`status ${p.status.replace(' ','-').toLowerCase()}`}><i/>{p.status}</span></span></button></div>})}</div><ShowMore shown={tilesShown} total={ordered.length} hint="Unread papers come first." onMore={moreTiles}/></>:<p className="muted">Counts papers marked read in {goal.month}{goal.group&&` tagged ${goal.group}`}. Add papers below to turn this into a checklist.</p>}<form className="quick-add" onSubmit={e=>{e.preventDefault();if(!draft.trim())return;onAdd(draft);setDraft('');}}><Plus size={15}/><input aria-label={`New paper for ${goal.title}`} placeholder="add paper by title… (fill in PDF & summary when you tick it off)" value={draft} onChange={e=>setDraft(e.target.value)}/><button disabled={busy||!draft.trim()}>Add tile</button></form>
 </section>}
// A separate top-layer dialog, so no browser can clip it to the paper form's box.
function ExpandedEditor({label,hint,value,onChange,onClose}){
 const ref=useRef(),text=useRef();
 // showModal() focuses the first button, so put the cursor at the end of the text afterwards.
 useEffect(()=>{const dialog=ref.current;dialog.showModal();const t=text.current;t.focus();t.setSelectionRange(t.value.length,t.value.length);return()=>dialog.close();},[]);
 return <dialog ref={ref} className="expanded-editor" aria-label={`${label} editor`} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}} onClick={e=>{if(e.target===ref.current)onClose();}}><div className="expanded-panel"><div className="expanded-head"><strong>{label}</strong><span className="muted">{hint} Esc or Done to close.</span><button type="button" className="primary" onClick={onClose}><Check size={15}/>Done</button></div><textarea ref={text} aria-label={`${label} (expanded)`} value={value} onChange={e=>onChange(e.target.value)}/></div></dialog>}
function PaperForm({initial,library,onSave,onClose,complete=false}){
 const [p,setP]=useState({...initial}),[file,setFile]=useState(null),[groupText,setGroupText]=useState(initial.groups.join(', ')),[saving,setSaving]=useState(false),[error,setError]=useState(''),[drafted,setDrafted]=useState(false);
 const [expanded,setExpanded]=useState(null),[extracting,setExtracting]=useState(false),[extractionMessage,setExtractionMessage]=useState('');
 const extraction=useRef(null),autoFields=useRef({}),touched=useRef(new Set());
 useEffect(()=>()=>extraction.current?.abort(),[]);
 const suggestions=suggestGroups(p,library);
 const update=(key,value)=>{touched.current.add(key);setP(prev=>({...prev,[key]:value}));};
 async function choosePdf(nextFile){
   extraction.current?.abort();
   const controller=new AbortController();extraction.current=controller;
   setFile(nextFile);setExtractionMessage('');
   const previous=autoFields.current;autoFields.current={};
   setP(prev=>mergeExtractedFields(prev,{},previous,touched.current));
   if(!nextFile){setExtracting(false);return;}
   setExtracting(true);
   try{
     const {details:extracted,pageCount}=await extractPaperDetails(nextFile,controller.signal);
     const detected=extracted.authors?{...extracted,authors:shortAuthors(extracted.authors)}:extracted;
     if(controller.signal.aborted)return;
     setP(prev=>{
       const next=mergeExtractedFields(prev,detected,{},touched.current);
       autoFields.current=Object.fromEntries(Object.keys(detected).filter(key=>!touched.current.has(key)&&!prev[key]).map(key=>[key,next[key]]));
       return pageCount?{...next,pages:pageCount}:next;
     });
     setExtractionMessage(Object.keys(detected).length?'PDF details detected. Empty fields were filled; existing entries were kept. Review title, authors, dates, and abstract before saving.':'No readable paper details found. This may be a scanned PDF; please enter the details manually.');
   }catch(error){if(!controller.signal.aborted)setExtractionMessage(error.message);}
   finally{if(extraction.current===controller)setExtracting(false);}
 }

 async function submit(e){e.preventDefault();if(extracting)return;setSaving(true);setError('');try{if(p.url&&!safeUrl(p.url))throw new Error('Use an http or https link for the original paper.');if(!p.title.trim())throw new Error('Please enter a paper title.');if(complete&&!file&&!p.file)throw new Error('Attach the annotated PDF to complete this paper.');if(complete&&!p.takeaway.trim())throw new Error('Write the takeaway (summary) to complete this paper.');const groups=[...new Set(groupText.split(',').map(s=>s.trim()).filter(Boolean))];await onSave({...p,...(complete?{status:'Read'}:{}),title:p.title.trim(),groups,ratings:cleanRatings(p.ratings,groups)},file);}catch(e){setError(e.message);}finally{setSaving(false);}}
 const open=(key,label)=>setExpanded({key,label});
 const expandButton=(key,label)=><button type="button" className="expand-button" aria-label={`Expand ${label}`} title="Open a larger editor" onClick={e=>{e.preventDefault();open(key,label);}}><Maximize2 size={13}/></button>;
 return <Modal title={complete?'Complete paper':p.id?'Edit paper':'New paper'} wide dismissBackdrop={false} onClose={()=>{if(expanded){setExpanded(null);return;}if(!saving)onClose();}}><form className="modal-body" onSubmit={submit}>{complete&&<div className="complete-steps" role="note"><strong>To tick this off:</strong><span className={file||p.file?'ok':''}>{file||p.file?'✓':'1.'} attach the annotated PDF</span><span className={p.takeaway.trim()?'ok':''}>{p.takeaway.trim()?'✓':'2.'} write the takeaway (summary)</span><span>3. methods, findings, limitations: optional</span></div>}{error&&<div className="alert error" role="alert">{error}</div>}<label className="upload-field"><Upload size={23}/><strong>{file?.name||p.file?.name||'Attach your annotated PDF'}</strong><span>Choose a PDF to fill in paper details · max 25 MB · processed in your browser</span><input aria-label="Annotated PDF" type="file" accept="application/pdf,.pdf" disabled={saving} onChange={e=>choosePdf(e.target.files[0]||null)}/></label>{(extracting||extractionMessage)&&<div className="pdf-import-status" role="status" aria-live="polite"><Terminal size={16}/><span>{extracting?'Reading PDF metadata and opening pages…':extractionMessage}</span></div>}<label>Paper title<input required value={p.title} onChange={e=>update('title',e.target.value)} placeholder="Paper title"/></label><div className="form-row"><label>Authors<input value={p.authors} onChange={e=>update('authors',e.target.value)} placeholder="First Author et al."/></label><label>Year<input type="number" min="1800" max="2200" value={p.year} onChange={e=>update('year',e.target.value)}/></label></div><div className="form-row"><label>Venue<input value={p.venue} onChange={e=>update('venue',e.target.value)} placeholder="Conference or journal"/></label><label>Reading status<select value={p.status} onChange={e=>update('status',e.target.value)}>{['To read','Reading','Read'].map(s=><option key={s}>{s}</option>)}</select></label></div><label>Original paper link<input type="url" value={p.url} onChange={e=>update('url',e.target.value)} placeholder="https://doi.org/…"/></label><label>Abstract <span className="muted">(extracted text, editable)</span><textarea rows="4" value={p.abstract||''} onClick={()=>open('abstract','Abstract')} onChange={e=>update('abstract',e.target.value)} placeholder="The paper’s abstract will appear here when detected."/></label><label>Reading notes<textarea rows="4" value={p.notes} onClick={()=>open('notes','Reading notes')} onChange={e=>update('notes',e.target.value)} placeholder="Observations, highlights, page references."/></label><div className="label-row"><label htmlFor="takeaway">The takeaway</label><button type="button" className="text-button accent" disabled={!p.notes.trim()} onClick={()=>{update('takeaway',draftTakeaway(p.notes));setDrafted(true);}}>Use opening notes</button></div><textarea id="takeaway" rows="3" value={p.takeaway} onClick={()=>open('takeaway','The takeaway')} onChange={e=>update('takeaway',e.target.value)} placeholder="One or two sentences."/>{drafted&&<p className="muted">Copied the opening sentences of your notes. Review this excerpt before saving; it is not an AI summary.</p>}<div className="form-row">{[['methods','Methods'],['findings','Key findings'],['limitations','Limitations'],['nextSteps','Where this leads']].map(([key,label])=><div key={key} className="expand-field"><span className="label-line"><label htmlFor={`field-${key}`}>{label}</label>{expandButton(key,label)}</span><textarea id={`field-${key}`} rows="3" value={p[key]||''} placeholder="One point per line" onClick={()=>open(key,label)} onChange={e=>update(key,e.target.value)}/></div>)}</div><label>Topic groups <span className="muted">(comma separated)</span><input value={groupText} onChange={e=>setGroupText(e.target.value)} placeholder="Memory systems, In-memory computing"/></label>{(()=>{const topics=[...new Set(groupText.split(',').map(s=>s.trim()).filter(Boolean))];return <div className="rating-field"><div className="rating-head">Relevance to each topic <span className="muted">(1–5 stars, optional{cloud?'; averages are shared anonymously with other readers':''})</span></div>{topics.length?topics.map(t=><div key={t.toLowerCase()} className="rating-row"><span>{t}</span><StarRating label={`Relevance to ${t}`} value={(p.ratings||{})[t]||0} onChange={n=>update('ratings',{...(p.ratings||{}),[t]:n})}/></div>):<p className="muted">Add topic groups above to rate how relevant this paper is to each one.</p>}</div>;})()}<div className="group-suggestions"><strong><Hash size={15}/> Suggested from your read papers</strong>{suggestions.length?<div className="suggested-tags">{suggestions.map(s=><button type="button" title={`Shared terms: ${s.matches.join(', ')}. Based on: ${s.evidence.join('; ')}`} key={s.name} onClick={()=>setGroupText([...new Set([...groupText.split(',').map(x=>x.trim()).filter(Boolean),s.name])].join(', '))}>+ {s.name}<small>{s.matches.slice(0,3).join(' · ')}</small></button>)}</div>:<p>Add notes to find related groups. For a new library, name your first groups yourself.</p>}<p>Suggestions compare your title, abstract, and notes with existing read-paper groups. Click to accept; you can always edit them.</p>
 {(()=>{const current=groupText.split(',').map(x=>x.trim()).filter(Boolean);const tags=keywordTags(p,library,[...current,...suggestions.map(s=>s.name)]);return <div className="keyword-tags"><strong><Hash size={15}/> Keywords from this paper</strong>{tags.length?<div className="suggested-tags">{tags.map(t=><button type="button" key={t.tag} aria-label={`Add tag ${t.tag}`} title={t.source==='keywords'?"From the paper's own keyword list":'Distinctive in this title and abstract, compared with your library'} onClick={()=>setGroupText([...new Set([...current,t.tag])].join(', '))}>+ {t.tag}<small>{t.source==='keywords'?'author keyword':'from the text'}</small></button>)}</div>:<p>Add a title and abstract (or attach the PDF) to see keyword tags.</p>}</div>;})()}</div><div className="modal-actions"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" disabled={saving||extracting}>{saving?'Saving…':extracting?'Reading PDF…':complete?'Mark complete':p.id?'Save changes':'Add paper'}<ArrowRight size={16}/></button></div>{expanded&&<ExpandedEditor label={expanded.label} hint={['methods','findings','limitations','nextSteps'].includes(expanded.key)?'One point per line. Each line shows as its own box.':'Saved as you type.'} value={p[expanded.key]||''} onChange={value=>update(expanded.key,value)} onClose={()=>setExpanded(null)}/>}</form></Modal>
}
function GoalForm({initial,groups,papers,onClose,onSave}){
 const [error,setError]=useState(''),[saving,setSaving]=useState(false),[picked,setPicked]=useState(()=>new Set(initial?.paperIds||[])),[filter,setFilter]=useState(''),[added,setAdded]=useState([]),[draft,setDraft]=useState('');
 const all=[...added,...papers];
 const addDraft=()=>{if(!draft.trim())return;const paper=newPaper(draft,'');setAdded(a=>[paper,...a]);setPicked(prev=>new Set(prev).add(paper.id));setDraft('');};
 // Unpicked papers are sorted by how similar their abstracts are to the ones already picked.
 const chosen=all.filter(p=>picked.has(p.id)),similar=similarityTo(chosen,all,papers);
 const options=all.filter(p=>picked.has(p.id)||(p.status!=='Read'&&paperMatches(p,filter))).sort((a,b)=>picked.has(b.id)-picked.has(a.id)||(similar.get(b.id)||0)-(similar.get(a.id)||0));
 const dueTouched=useRef(!!initial?.due);
 // Picked papers always show (they sort first); the others are paged 20 at a time below them.
 const [pageN,morePage]=usePage(filter),pickedShown=options.filter(p=>picked.has(p.id)).length,limit=pickedShown+pageN;
 const toggle=id=>setPicked(prev=>{const next=new Set(prev);next.has(id)?next.delete(id):next.add(id);return next;});
 return <Modal title={initial?'Edit goal':'New reading goal'} wide onClose={()=>{if(!saving)onClose();}}><form className="modal-body" onSubmit={async e=>{e.preventDefault();const form=new FormData(e.currentTarget);setSaving(true);try{const paperIds=all.filter(p=>picked.has(p.id)).map(p=>p.id);if(!paperIds.length)throw new Error('Pick or add at least one paper for this goal.');const group=String(form.get('group')||'').trim();await onSave({...initial,id:initial?.id||crypto.randomUUID(),title:form.get('title').trim(),month:form.get('month'),target:paperIds.length,group,due:form.get('due'),paperIds},added.map(p=>({...p,groups:group?[group]:[]})));}catch(e){setError(e.message);}finally{setSaving(false);}}}>{error&&<div className="alert error" role="alert">{error}</div>}<label>Goal name<input name="title" required defaultValue={initial?.title} placeholder="Understand memory-efficient training"/></label><div className="form-row three"><label>Month<input type="month" name="month" required defaultValue={initial?.month||monthNow()} onChange={e=>{const d=e.currentTarget.form.elements.due;if(e.target.value&&!dueTouched.current)d.value=monthEnd(e.target.value);}}/></label><label>Target completion date<input type="date" name="due" required defaultValue={initial?.due||monthEnd(initial?.month||monthNow())} onChange={()=>{dueTouched.current=true;}}/></label><label>Papers to finish<input value={picked.size} readOnly aria-readonly="true" tabIndex={-1} className="readonly" title="Set by the papers you pick or add below"/></label></div>
 <fieldset className="paper-picker"><legend>Papers for this goal <span className="muted">({picked.size} selected · each becomes a tile to tick off)</span></legend><div className="picker-add"><Plus size={15}/><input aria-label="New paper title" placeholder="new paper title → adds a blank tile" value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addDraft();}}}/><button type="button" disabled={!draft.trim()} onClick={addDraft}>Add new</button></div><label className="search picker-search"><Search size={15}/><input aria-label="Filter papers" placeholder="or search your unread papers (partial words work)…" value={filter} onChange={e=>setFilter(e.target.value)}/></label><div className="picker-list">{options.slice(0,limit).map(p=><label key={p.id} className={`picker-row ${picked.has(p.id)?'on':''}`}><input type="checkbox" checked={picked.has(p.id)} onChange={()=>toggle(p.id)}/><span><strong>{p.title}</strong><small>{added.includes(p)?'new · blank tile':[p.venue,p.year,p.status].filter(Boolean).join(' · ')}</small></span>{!picked.has(p.id)&&chosen.length>0&&(similar.get(p.id)||0)>=0.05&&<span className="match-tag" title="Abstract similarity to the papers you've picked">{percent(similar.get(p.id))} match</span>}</label>)}{!options.length&&<p className="muted">No unread papers match. Add papers to your library first.</p>}<ShowMore shown={pageN} total={options.length-pickedShown} noun="other papers" hint="Filter to find a paper." onMore={morePage}/></div></fieldset>
 <label>Focus topic <span className="muted">(pick one or type a new topic)</span><input name="group" list="goal-topics" defaultValue={initial?.group||''} placeholder="All topics" autoComplete="off" maxLength={60}/><datalist id="goal-topics">{groups.map(g=><option key={g} value={g}/>)}</datalist></label><p className="muted">Progress counts the papers you tick off. Ticking one off asks for its annotated PDF and summary.</p><div className="modal-actions"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="primary" disabled={saving}>{saving?'Saving…':initial?'Save goal':'Create goal'}</button></div></form></Modal>}
const GoogleMark=()=><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>;
function AuthModal({user,onClose,stats,onFriends,onSignOut,invited}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[google,setGoogle]=useState(null);
 // Ask Supabase whether Google is enabled, so a misconfigured project shows a clear message instead of a raw error page.
 useEffect(()=>{if(!cloud||user)return;let alive=true;googleEnabled().then(on=>alive&&setGoogle(on)).catch(()=>alive&&setGoogle(true));return()=>{alive=false;};},[user]);
 async function signIn(){setBusy(true);setError('');try{const {error}=await cloud.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});if(error)throw error;}catch(e){setError(e.message||'Could not start Google sign-in.');setBusy(false);}}
 return <Modal title={user?'Account':'Log in'} onClose={onClose}><div className="modal-body">{user?<AccountDetails user={user} stats={stats} onFriends={onFriends} onSignOut={onSignOut}/>:!cloud?<><p>Login and signup require a connected Supabase project.</p><p>Follow the setup in <strong>README.md</strong> to enable accounts, private file storage, and syncing. Your local workspace is ready to use now.</p><button className="primary" onClick={onClose}>Continue locally</button></>:<>{invited&&<div className="alert" role="status">You've been invited to papertrail. Sign in with the Google account for the email address the invite was sent to, and you'll join straight away.</div>}<p>Sign in with your Google account to keep your reading notes and PDFs in a private library across devices. There is no separate password to remember.</p>{error&&<div className="alert error" role="alert">{error}</div>}{google===false&&<div className="alert error" role="alert">Google sign-in is not enabled for this Supabase project yet. Turn on the Google provider in Supabase → Authentication → Providers (see README.md).</div>}<button className="google-button full" disabled={busy||google===false} onClick={signIn}><GoogleMark/>{busy?'Redirecting to Google…':'Continue with Google'}</button><p className="muted">Google shares your name, email and profile picture with this app's Supabase project. Your library stays private to your account. Local example data stays separate.</p></>}</div></Modal>}
export default App;

