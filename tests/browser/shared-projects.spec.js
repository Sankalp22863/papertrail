import {test,expect} from '@playwright/test';
import {newProject} from '../../src/projects-core.js';
// Runs against the auth-test build (AUTH_REGRESSION=1). Every Supabase request is answered here.
test.skip(!process.env.AUTH_REGRESSION,'Requires the isolated auth-test build');
const base='https://papertrail-auth-test.supabase.co',key='sb-papertrail-auth-test-auth-token';
const me='11111111-1111-4111-8111-111111111111',ada='22222222-2222-4222-8222-222222222222',cara='55555555-5555-4555-8555-555555555555';
const user={id:me,email:'reader@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'google'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const session={user,access_token:'t',refresh_token:'r',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const paper={id:'lib-1',title:'Attention Is All You Need',url:'https://arxiv.org/abs/1706.03762',authors:'Ashish Vaswani et al.',year:'2017',status:'Read',groups:[],notes:'PRIVATE',addedAt:'2026-01-01'};
const profiles=[{id:me,email:'reader@example.test',display_name:'Reader One',handle:'reader_0001',avatar_url:''},{id:ada,email:'ada@example.test',display_name:'Ada Lovelace',handle:'ada_lovelace',avatar_url:''},{id:cara,email:'cara@example.test',display_name:'Cara Cache',handle:'cara_c',avatar_url:''}];

async function setup(page){
 const solo=newProject({title:'Solo idea',templateId:'blank'});solo.paperIds=['lib-1'];
 const team=newProject({title:'Team study',templateId:'course-project'});
 const {id:_,...teamData}=team;
 const db={row:{id:'sp1',owner_id:me,data:{...teamData,paperRefs:[{keys:['arxiv:2205.14135'],title:'FlashAttention',authors:'Tri Dao et al.',year:'2022',url:'https://arxiv.org/abs/2205.14135'}]},version:2,updated_at:'2026-11-30T00:00:00Z',updated_by:ada},members:[me,ada],saves:[],calls:[],clashOnce:true,deletes:[],
  versions:[
   {project_id:'sp1',user_id:ada,tile_id:'tA',paper_id:'ada-1',paper_keys:['arxiv:1706.03762'],shared_at:'2026-11-29T00:00:00Z',paper:{title:'Attention Is All You Need',authors:'Ashish Vaswani et al.',year:'2017',status:'Read',takeaway:'Ada: attention replaces recurrence.',notes:'Ada notes: compare with RNN baselines.',ratings:{Memory:4},pdf:{path:`${ada}/attn.pdf`,name:'attn.pdf'},include:{notes:true,pdf:true,ratings:true}}},
   {project_id:'sp1',user_id:me,tile_id:'tA',paper_id:'lib-1',paper_keys:['arxiv:1706.03762','title:attention is all you need'],shared_at:'2026-11-30T00:00:00Z',paper:{title:'Attention Is All You Need',takeaway:'My takeaway.',notes:'',include:{notes:true,pdf:true,ratings:true}}},
  ]};
 await page.route(base+'/**',async route=>{
  const url=decodeURIComponent(route.request().url()),body=()=>route.request().postDataJSON();
  if(url.includes('/auth/v1/user'))return route.fulfill({json:user});
  if(url.includes('/rest/v1/libraries'))return route.fulfill({json:{data:{papers:[paper],goals:[],projects:[solo]}}});
  if(url.includes('/rest/v1/rpc/save_shared_project')){const b=body();db.saves.push(b);
   // The first save clashes with a friend's newer edit (version 3), which added a link.
   if(db.clashOnce){db.clashOnce=false;db.row={...db.row,version:3,updated_by:ada,data:{...db.row.data,links:[{url:'https://github.com/ada/repo',kind:'github',label:'Ada repo'}]}};return route.fulfill({json:null});}
   if(b.expected!==db.row.version)return route.fulfill({json:null});
   db.row={...db.row,data:b.project,version:db.row.version+1,updated_by:me};return route.fulfill({json:db.row.version});}
  if(url.includes('/rest/v1/rpc/')){const fn=url.split('/rpc/')[1].split('?')[0];db.calls.push([fn,body()]);
   if(fn==='add_project_member'){db.members.push(body().friend);return route.fulfill({json:null});}
   if(fn==='create_shared_project')return route.fulfill({json:'sp2'});
   return route.fulfill({json:null});}
  if(url.includes('/rest/v1/project_shares')){if(route.request().method()==='DELETE'){db.deletes.push(url);return route.fulfill({json:[]});}const uid=url.match(/user_id=eq\.([0-9a-f-]+)/)?.[1];return route.fulfill({json:uid?db.versions.filter(v=>v.user_id===uid):db.versions});}
  if(url.includes('/rest/v1/shared_projects'))return route.fulfill({json:[db.row]});
  if(url.includes('/rest/v1/project_members'))return route.fulfill({json:db.members.map(user_id=>({project_id:'sp1',user_id}))});
  if(url.includes('/rest/v1/profiles'))return route.fulfill({json:profiles});
  if(url.includes('/rest/v1/friendships')&&url.includes('status=eq.pending'))return route.fulfill({json:[]});
  if(url.includes('/rest/v1/friendships'))return route.fulfill({json:[{requester:me,addressee:ada,status:'accepted'},{requester:me,addressee:cara,status:'accepted'}]});
  return route.fulfill({json:[]});
 });
 await page.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key,session});
 return {db,solo};
}
test('shared projects: members, papers from friends, clash-safe saves, and sharing a private project',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const {db}=await setup(page);
 await page.goto('/');
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await page.getByRole('tab',{name:/Team study/}).click();
 // The tile shows avatars and a summary; members and controls live in Project settings.
 await expect(page.getByText(/last edit by Ada Lovelace/)).toBeVisible();
 await expect(page.getByRole('list',{name:'Project members'})).toHaveCount(0);
 // A paper only Ada has: visible, with a way to add it to my library.
 const ref=page.locator('.related.not-mine');
 await expect(ref).toContainText('FlashAttention');
 await expect(ref).toContainText('not in your library');
 await expect(ref.getByRole('button',{name:'Add to my library'})).toBeVisible();
 // Add Cara through Project settings and the search pop-up.
 await page.getByRole('button',{name:'Project settings',exact:true}).click();
 const settings=page.getByRole('dialog',{name:'Team study: settings'});
 const members=settings.getByRole('list',{name:'Project members'});
 await expect(members).toContainText('Ada Lovelace');
 await expect(settings.getByRole('button',{name:'Delete project'})).toBeVisible();
 await page.screenshot({path:'test-results/project-settings.png'});
 await settings.getByRole('button',{name:'Add people'}).click();
 const picker=page.getByRole('dialog',{name:'Add people to Team study'});
 await expect(picker.getByRole('listitem').filter({hasText:'Ada Lovelace'})).toContainText('In this project');
 await picker.getByRole('button',{name:'Add Cara Cache'}).click();
 await expect(picker.getByRole('listitem').filter({hasText:'Cara Cache'})).toContainText('Added');
 await picker.getByRole('button',{name:'Done'}).click();
 await expect(members).toContainText('Cara Cache');
 await settings.getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('button',{name:/members: open project settings/})).toContainText('Cara Cache');
 // Ticking a task clashes with Ada's newer save: the app reloads hers and re-applies my tick.
 await page.getByRole('checkbox',{name:'Pick the topic'}).click();
 await expect(page.getByRole('checkbox',{name:'Pick the topic'})).toBeChecked();
 await expect(page.getByRole('link',{name:/Ada repo/})).toBeVisible();
 expect(db.saves.map(s=>s.expected)).toEqual([2,3]);
 expect(db.saves[1].project.links[0].label).toBe('Ada repo');
 expect(db.saves[1].project.stages[0].tasks[0].done).toBe(true);
 expect(db.saves[1].project).not.toHaveProperty('shared');
 await page.screenshot({path:'test-results/shared-project.png',fullPage:true});
 // Sharing a private project sends references, not library ids or notes.
 await page.getByRole('tab',{name:/Solo idea/}).click();
 await expect(page.getByText('Private project: only you can see it.')).toBeVisible();
 await page.getByRole('button',{name:'Share with friends'}).click();
 await expect.poll(()=>db.calls.find(c=>c[0]==='create_shared_project')).toBeTruthy();
 const created=db.calls.find(c=>c[0]==='create_shared_project')[1].project;
 expect(created.title).toBe('Solo idea');
 expect(created.paperRefs.map(r=>r.title)).toEqual(['Attention Is All You Need']);
 expect(created).not.toHaveProperty('paperIds');
 expect(JSON.stringify(created)).not.toContain('PRIVATE');
 expect(errors).toEqual([]);
});
test('a paper several members added shows one row; pick a person to read their version',async({page})=>{
 const {db}=await setup(page);
 await page.goto('/');
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await page.getByRole('tab',{name:/Team study/}).click();
 const row=page.getByRole('button',{name:'Attention Is All You Need: 2 versions'});
 await expect(row).toContainText('2/10 versions');
 await expect(page.locator('.related.not-mine')).toContainText('FlashAttention'); // older reference still shown
 await row.click();
 const modal=page.getByRole('dialog',{name:'Attention Is All You Need'});
 const strip=modal.getByRole('tablist',{name:'People who added this paper'});
 await expect(strip.getByRole('tab')).toHaveCount(2);
 await expect(strip.getByRole('tab').first()).toHaveAccessibleName('Your version');
 await expect(modal).toContainText('My takeaway.');
 await strip.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(modal).toContainText('Ada notes: compare with RNN baselines.');
 await expect(strip.getByRole('tab',{name:"Ada Lovelace's version"})).toHaveAttribute('aria-selected','true');
 await expect(strip.getByRole('tab',{name:'Your version'})).toHaveAttribute('aria-selected','false');
 await page.mouse.move(0,0);
 await expect(modal).toContainText("Ada Lovelace's relevance ratings");
 await expect(modal.getByRole('button',{name:'Open annotated PDF'})).toBeVisible();
 await expect(modal.getByRole('button',{name:'Open my copy'})).toBeVisible();
 await expect(modal.getByRole('button',{name:'Take down'})).toBeVisible(); // I own the project
 await page.screenshot({path:'test-results/project-versions.png'});
 await strip.getByRole('tab',{name:'Your version'}).click();
 await modal.getByRole('button',{name:'Remove my version'}).click();
 await page.getByRole('dialog',{name:'Remove your version?'}).getByRole('button',{name:'Remove'}).click();
 await expect.poll(()=>db.deletes.length).toBe(1);
 await page.getByRole('button',{name:'More actions for Attention Is All You Need'}).click();
 await expect(page.getByRole('menuitem',{name:'Remove for everyone'})).toBeVisible();
 await page.getByRole('menuitem',{name:'Remove for everyone'}).click();
 await page.getByRole('dialog',{name:'Remove this paper for everyone?'}).getByRole('button',{name:'Remove for everyone'}).click();
 await expect.poll(()=>db.deletes.length).toBe(2);
 expect(db.deletes[1]).toContain('tile_id=eq.tA');
 expect(db.deletes[1]).not.toContain('user_id=');
 expect(db.deletes[0]).toContain(`user_id=eq.${me}`);
 // Choosing papers in a shared project uses the share checklist; my paper starts ticked.
 await page.getByRole('button',{name:'Add papers',exact:true}).click();
 const pick=page.getByRole('dialog',{name:'Add papers to this project'});
 // The sharing choices are collapsed to one line; open it to change them.
 await expect(pick.getByText('Sharing with your version:')).toContainText('summary + PDF, notes, ratings');
 await expect(pick.getByRole('checkbox',{name:/Annotated PDF/})).toBeHidden();
 await pick.getByText('Sharing with your version:').click();
 await expect(pick.getByRole('checkbox',{name:/Annotated PDF/})).toBeChecked();
 await expect(pick.getByRole('checkbox',{name:/Personal notes/})).toBeChecked();
 await expect(pick.getByRole('checkbox',{name:/Attention Is All You Need/})).toBeChecked();
 await expect(pick.getByRole('checkbox',{name:/Attention Is All You Need/})).toBeDisabled();
 await page.screenshot({path:'test-results/add-papers.png'});
});
