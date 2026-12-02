import {test,expect} from '@playwright/test';
// Runs against the auth-test build (AUTH_REGRESSION=1, VITE_SUPABASE_URL=https://papertrail-auth-test.supabase.co).
// Every Supabase request is answered here; no real account or network is used.
test.skip(!process.env.AUTH_REGRESSION,'Requires the isolated auth-test build');
const base='https://papertrail-auth-test.supabase.co';
const key='sb-papertrail-auth-test-auth-token';
const me='11111111-1111-4111-8111-111111111111',ada='22222222-2222-4222-8222-222222222222',bob='33333333-3333-4333-8333-333333333333';
const cara='55555555-5555-4555-8555-555555555555',dee='66666666-6666-4666-8666-666666666666';
const others=Array.from({length:8},(_,i)=>`4444444${i}-4444-4444-8444-444444444444`);
const user={id:me,email:'reader@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'google'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const session={user,access_token:'test-access-token',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const second={id:'lib-2',title:'Tensor Compilers for Sparse Workloads',url:'https://arxiv.org/abs/2301.00001',authors:'Reader One',year:'2024',venue:'PLDI',status:'To read',groups:['Compilers'],takeaway:'Compilers that cut memory traffic and bandwidth for sparse training workloads.',notes:'',ratings:{},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:'2026-02-01'};
const mine={id:'lib-1',title:'Efficient Memory Systems for Training',url:'https://doi.org/10.1145/3000001',authors:'Reader One',year:'2025',venue:'ISCA',status:'Read',groups:['Memory'],takeaway:'My takeaway.',notes:'PRIVATE NOTE',ratings:{Memory:5},file:{id:`${'11111111-1111-4111-8111-111111111111'}/annotated.pdf`,name:'annotated.pdf',local:false},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:'2026-01-01'};
const profiles=[{id:me,email:'reader@example.test',display_name:'Reader One',avatar_url:'',handle:'reader_0001'},{id:ada,email:'ada@example.test',display_name:'Ada Lovelace',avatar_url:'',handle:'ada_lovelace'},{id:bob,email:'bob@example.test',display_name:'Bob Byte',avatar_url:'',handle:'bob_byte'},{id:cara,email:'cara@example.test',display_name:'Cara Cache',avatar_url:'',handle:'cara_c'},...others.map((id,i)=>({id,email:`u${i}@example.test`,display_name:`Reader ${i+2}`,avatar_url:''}))];
const snap=(p,extra={})=>({title:p.title,authors:p.authors||'',year:p.year||'',venue:p.venue||'',url:p.url||'',status:p.status||'To read',takeaway:'',methods:'',findings:'',limitations:'',nextSteps:'',abstract:'',topics:[],...extra});
const shares=[
 {group_id:'g1',user_id:me,tile_id:'t1',paper_id:'lib-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'My takeaway.',ratings:{Memory:5}}),shared_at:'2026-11-01T00:00:00Z'},
 {group_id:'g1',user_id:ada,tile_id:'t1',paper_id:'a-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'Ada thinks the bandwidth model is the key idea.',status:'Reading',notes:'Ada: check Table 3 against our numbers.',ratings:{memory:4,Compilers:2},pdf:{path:'22222222-2222-4222-8222-222222222222/ada.pdf',name:'ada.pdf'},include:{notes:true,pdf:true}}),shared_at:'2026-11-02T00:00:00Z'},
 ...others.map((id,i)=>({group_id:'g1',user_id:id,tile_id:'t1',paper_id:'o'+i,paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:`Reader ${i+2} notes.`}),shared_at:`2026-11-0${i+3>9?9:i+3}T00:00:00Z`})),
 {group_id:'g1',user_id:ada,tile_id:'t2',paper_id:'a-2',paper_keys:['arxiv:2205.14135'],paper:snap({title:'FlashAttention: Fast and Memory-Efficient Exact Attention',url:'https://arxiv.org/abs/2205.14135',year:'2022',venue:'NeurIPS'},{takeaway:'Tiling beats HBM traffic.',topics:['Memory systems']}),shared_at:'2026-11-20T00:00:00Z'},
];
async function mock(page,shareCalls,rpcCalls=[],{extraTiles=0,emailWorks=true,pending=[{requester:bob,addressee:me,status:'pending',created_at:'2026-11-30T00:00:00Z'}],seen=true}={}){
 await page.route(base+'/**',async route=>{
  const url=decodeURIComponent(route.request().url());
  if(url.includes('/auth/v1/user'))return route.fulfill({json:user});
  if(url.includes('/rest/v1/libraries'))return route.fulfill({json:{data:{papers:[mine,second],goals:[]}}});
  if(url.includes('/rest/v1/rpc/search_profiles')){const q=route.request().postDataJSON().query.toLowerCase();return route.fulfill({json:[{id:dee,handle:'dee_dram',display_name:'Dee Dram',avatar_url:'',relation:null},{id:bob,handle:'bob_byte',display_name:'Bob Byte',avatar_url:'',relation:'received'},{id:ada,handle:'ada_lovelace',display_name:'Ada Lovelace',avatar_url:'',relation:'friend'}].filter(p=>p.handle.startsWith(q)||p.display_name.toLowerCase().startsWith(q))});}
  if(url.includes('/rest/v1/rpc/friend_profile')){const other=route.request().postDataJSON().other;return route.fulfill({json:other===me?{hidden:false}:{hidden:false,since:'2025-09-15T00:00:00Z',papers:20,read:9,reading:3,to_read:8,with_pdf:6,with_takeaway:7,first_added:'2025-01-04',last_read:'2026-11-20',read_months:{'2026-11':2,'2026-10':1,'2026-09':3},topics:[{name:'Memory',papers:11,read:6},{name:'Robotics',papers:4,read:1}]}});}
  if(url.includes('/rest/v1/rpc/set_stats_hidden')){rpcCalls.push(['set_stats_hidden',route.request().postDataJSON()]);return route.fulfill({json:null});}
  if(url.includes('/rest/v1/rpc/request_friend')){rpcCalls.push(['request_friend',route.request().postDataJSON()]);return route.fulfill({json:'pending'});}
  if(url.includes('/rest/v1/rpc/set_handle')){rpcCalls.push(['set_handle',route.request().postDataJSON()]);return route.fulfill({json:'reader_one'});}
  if(url.includes('/rest/v1/rpc/share_paper')){shareCalls.push(route.request().postDataJSON());return route.fulfill({json:'t1'});}
  if(url.includes('/storage/v1/object/sign/'))return route.fulfill({json:{signedURL:'/object/sign/papers/ada.pdf?token=signed-for-member'}});
  if(url.includes('/rest/v1/profiles'))return route.fulfill({json:url.includes('id=eq.')?profiles.filter(p=>url.includes('id=eq.'+p.id)):profiles});
  if(url.includes('/rest/v1/friendships')&&url.includes('status=eq.pending'))return route.fulfill({json:pending});
  if(url.includes('/rest/v1/friendships'))return route.fulfill({json:[{requester:me,addressee:ada,status:'accepted'},{requester:cara,addressee:me,status:'accepted'},...pending,...others.map(id=>({requester:me,addressee:id,status:'accepted'})),...(rpcCalls.some(c=>c[0]==='request_friend'&&c[1].target==='dee_dram')?[{requester:me,addressee:dee,status:'pending'}]:[])]});
  if(url.includes('/rest/v1/rpc/create_invite')){const b=route.request().postDataJSON();rpcCalls.push(['create_invite',b]);return route.fulfill({json:{id:'inv-'+rpcCalls.length,token:'tok-'+rpcCalls.length,email:b.invite_email.toLowerCase(),expires_at:'2026-12-09T00:00:00Z',emailed_at:null}});}
  if(url.includes('/rest/v1/rpc/accept_invite')){rpcCalls.push(['accept_invite',route.request().postDataJSON()]);return route.fulfill({json:{kind:'group',target:'g2',name:"Ada's circle",joined:true,inviter:'Ada Lovelace'}});}
  if(url.includes('/functions/v1/send-invite')){rpcCalls.push(['send-invite',route.request().postDataJSON()]);return emailWorks?route.fulfill({json:{sent:true}}):route.fulfill({status:503,json:{error:'Email sending is not set up yet.'}});}
  if(url.includes('/rest/v1/invites'))return route.fulfill({json:[]});
  if(url.includes('/rest/v1/rpc/create_reading_group')){rpcCalls.push(['create_reading_group',route.request().postDataJSON()]);return route.fulfill({json:'g9'});}
  for(const fn of ['add_group_member','remove_friend'])if(url.includes('/rest/v1/rpc/'+fn)){rpcCalls.push([fn,route.request().postDataJSON()]);return route.fulfill({json:null});}
  if(url.includes('/rest/v1/rpc/set_group_meeting')){rpcCalls.push(['set_group_meeting',route.request().postDataJSON()]);return route.fulfill({json:route.request().postDataJSON().meeting});}
  if(url.includes('/rest/v1/rpc/set_member_role')){rpcCalls.push(['set_member_role',route.request().postDataJSON()]);return route.fulfill({json:null});}
  if(url.includes('/rest/v1/reading_groups')&&route.request().method()==='PATCH'){rpcCalls.push(['rename',url.match(/id=eq\.([\w-]+)/)?.[1],route.request().postDataJSON()]);return route.fulfill({json:[]});}
  if(url.includes('/rest/v1/reading_groups'))return route.fulfill({json:[{id:'g1',name:'Memory club',owner_id:me,created_at:'2026-10-01T00:00:00Z',meeting:{repeat:'once',date:'2030-01-10',time:'16:00',tz:'America/New_York',duration:60,link:'https://meet.example/club',note:'one paper each'}},{id:'g2',name:"Ada's circle",owner_id:ada,created_at:'2026-10-02T00:00:00Z'},...(rpcCalls.some(c=>c[0]==='create_reading_group')?[{id:'g9',name:'Compilers circle',owner_id:me,created_at:'2026-12-01T00:00:00Z',meeting:null}]:[])]});
  if(url.includes('/rest/v1/reading_group_members'))return route.fulfill({json:[
   ...[me,ada,...others].map(user_id=>({group_id:'g1',user_id,role:user_id===me||user_id===ada?'admin':'member'})),
   {group_id:'g2',user_id:ada,role:'admin'},{group_id:'g2',user_id:me,role:'member'},{group_id:'g2',user_id:bob,role:'member'}]});
  if(url.includes('/rest/v1/group_shares')){
   if(url.includes('user_id=eq.'))return route.fulfill({json:[]}); // library sync: nothing stale
   if(url.includes('group_id=eq.g2'))return route.fulfill({json:[]});
   if(url.includes('paper_keys=ov.'))return route.fulfill({json:shareCalls.length?shares.slice(0,1):[]});
   // Extra papers (Ada shares most of them) to exercise the deck view.
   const extra=Array.from({length:extraTiles},(_,i)=>({group_id:'g1',user_id:i%4===3?others[0]:ada,tile_id:`x${i}`,paper_id:`ax${i}`,paper_keys:[`title:extra paper number ${i}`],shared_at:`2026-10-${String(10+i).padStart(2,'0')}T00:00:00Z`,paper:snap({title:i===4?'Systolic arrays for sparse attention':`Extra paper number ${i}`,venue:'MICRO',year:'2025'},{takeaway:`Takeaway ${i}.`})}));
   return route.fulfill({json:[...shares,...extra]});
  }
  return route.fulfill({json:{}});
 });
 await page.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key,session});
 // Most tests treat the waiting request as already seen, so its pop-up doesn't cover the page.
 if(seen)await page.addInitScript(({me,keys})=>{if(!localStorage.getItem('papertrail-seen-requests-'+me))localStorage.setItem('papertrail-seen-requests-'+me,JSON.stringify(keys));},{me,keys:pending.map(r=>`${r.requester}:${r.created_at}`)});
}
test('group tiles show each sharer as a circle; picking one shows their version',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByRole('tab',{name:/Memory club/})).toHaveAttribute('aria-selected','true');
 // Members live in the Group info pop-up; the tile only shows their avatars.
 await expect(page.getByRole('list',{name:'Members'})).toHaveCount(0);
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Memory club'}).getByRole('list',{name:'Members'})).toContainText('Ada Lovelace');
 await page.getByRole('dialog',{name:'Memory club'}).getByRole('button',{name:'Done'}).click();
 const tile=page.getByRole('article',{name:'Efficient Memory Systems for Training'});
 const strip=tile.getByRole('tablist');
 await expect(strip.getByRole('tab')).toHaveCount(10);
 await expect(tile.getByText('10/10 versions')).toBeVisible();
 await expect(strip.getByRole('tab').first()).toHaveAccessibleName('Your version');
 expect(await strip.evaluate(el=>getComputedStyle(el).overflowX)).toBe('auto');
 expect(await strip.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
 await expect(tile.getByText('My takeaway.')).toBeVisible();
 // Ratings from everyone who shared them are averaged per topic (Memory: 5 and 4).
 const avg=tile.getByLabel('Group ratings');
 await expect(avg).toContainText('Memory4.5(2)');
 await expect(avg).toContainText('Compilers2.0(1)');
 await expect(tile.getByRole('button',{name:'Unshare'})).toBeVisible();
 await tile.getByRole('button',{name:'Unshare'}).click();
 await expect(page.getByRole('dialog',{name:'Unshare this paper?'})).toContainText('“Memory club”');
 await page.getByRole('dialog',{name:'Unshare this paper?'}).getByRole('button',{name:'Cancel'}).click();
 await expect(tile.getByText('in your library')).toBeVisible();
 await strip.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(tile.getByText('Ada thinks the bandwidth model is the key idea.')).toBeVisible();
 await expect(tile.getByRole('button',{name:'Unshare'})).toHaveCount(0);
 await tile.getByRole('button',{name:'Read version'}).click();
 await expect(page.getByRole('dialog',{name:"Ada Lovelace's version"})).toContainText('Ada thinks the bandwidth model');
 await page.getByRole('button',{name:'Close dialog'}).click();
 // A paper only a friend has can be pulled into my library, without their notes.
 const other=page.getByRole('article',{name:/FlashAttention/});
 // Each tile links to the original paper, opening in a new tab.
 const link=other.getByRole('link',{name:/Original paper/});
 await expect(link).toHaveAttribute('href','https://arxiv.org/abs/2205.14135');
 await expect(link).toHaveAttribute('target','_blank');
 await other.getByRole('button',{name:'Add to my library'}).click();
 await expect(page.getByLabel('Paper title')).toHaveValue('FlashAttention: Fast and Memory-Efficient Exact Attention');
 await page.screenshot({path:'test-results/groups-add.png'});
 await page.getByRole('button',{name:'Close dialog'}).click();
 await page.screenshot({path:'test-results/groups-page.png',fullPage:true});
 expect(errors).toEqual([]);
});
test('sharing asks what to include: annotated PDF and notes are ticked by default',async({page})=>{
 const calls=[];
 await mock(page,calls);
 await page.goto('/');
 await page.getByRole('button',{name:/Efficient Memory Systems for Training/}).click();
 await page.getByRole('button',{name:'Share with a group'}).click();
 const dialog=page.getByRole('dialog',{name:'Share with a group'});
 await expect(dialog.getByRole('checkbox',{name:/Annotated PDF/})).toBeChecked();
 await expect(dialog.getByRole('checkbox',{name:/Personal notes/})).toBeChecked();
 await expect(dialog.getByRole('checkbox',{name:/Star ratings/})).toBeChecked();
 await page.screenshot({path:'test-results/share-options.png'});
 await expect(dialog).toContainText('not shared here yet');
 await dialog.getByRole('button',{name:'Share to Memory club'}).click();
 await expect(dialog.getByRole('button',{name:'Unshare from Memory club'})).toBeVisible();
 expect(calls).toHaveLength(1);
 expect(calls[0].target).toBe('g1');
 expect(calls[0].keys).toEqual(['doi:10.1145/3000001','title:efficient memory systems for training']);
 expect(calls[0].snapshot).toMatchObject({takeaway:'My takeaway.',notes:'PRIVATE NOTE',pdf:{path:'11111111-1111-4111-8111-111111111111/annotated.pdf',name:'annotated.pdf'},include:{notes:true,pdf:true}});
 expect(calls[0].snapshot).toMatchObject({ratings:{Memory:5},include:{ratings:true}});
 // Unticking notes offers to update what that group already has.
 await dialog.getByRole('checkbox',{name:/Personal notes/}).uncheck();
 await dialog.getByRole('button',{name:'Update what is shared with Memory club'}).click();
 await expect.poll(()=>calls.length).toBe(2);
 expect(calls[1].snapshot).not.toHaveProperty('notes');
 expect(calls[1].snapshot).toMatchObject({include:{notes:false,pdf:true}});
 // Unsharing asks first; "Keep sharing" changes nothing.
 const deletes=[];page.on('request',r=>{if(r.method()==='DELETE'&&r.url().includes('group_shares'))deletes.push(r.url());});
 await dialog.getByRole('button',{name:'Unshare from Memory club'}).click();
 const confirm=page.getByRole('dialog',{name:'Unshare this paper?'});
 await expect(confirm).toContainText('Remove “Efficient Memory Systems for Training” from “Memory club”?');
 await confirm.getByRole('button',{name:'Keep sharing'}).click();
 await expect(confirm).toHaveCount(0);
 expect(deletes).toHaveLength(0);
 await dialog.getByRole('button',{name:'Unshare from Memory club'}).click();
 await page.getByRole('dialog',{name:'Unshare this paper?'}).getByRole('button',{name:'Unshare'}).click();
 await expect.poll(()=>deletes.length).toBe(1);
});
test("a friend's version shows their notes and opens their annotated PDF",async({page})=>{
 await mock(page,[]);
 // The PDF opens in a new tab, which the page-level mock doesn't cover.
 await page.context().route(base+'/storage/v1/object/sign/**',route=>{return route.request().method()==='POST'?route.fulfill({json:{signedURL:'/object/sign/papers/ada.pdf?token=signed-for-member'}}):route.fulfill({contentType:'application/pdf',body:'%PDF-1.4'});});
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 const tile=page.getByRole('article',{name:'Efficient Memory Systems for Training'});
 await tile.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(tile).toContainText('annotated PDF');
 await tile.getByRole('button',{name:'Read version'}).click();
 const version=page.getByRole('dialog',{name:"Ada Lovelace's version"});
 await expect(version).toContainText("Ada Lovelace's reading notes");
 await expect(version).toContainText('Ada: check Table 3 against our numbers.');
 await expect(version).toContainText("Ada Lovelace's relevance ratings");
 await expect(version).toContainText('Compilers2/5');
 const popup=page.waitForEvent('popup');
 const signRequest=page.waitForRequest(r=>r.url().includes('/storage/v1/object/sign/'));
 await version.getByRole('button',{name:'Open annotated PDF'}).click();
 expect((await popup).url()).toContain('token=signed-for-member');
 expect(decodeURIComponent((await signRequest).url())).toContain('/object/sign/papers/22222222-2222-4222-8222-222222222222/ada.pdf');
});
test('signed-out visitors are asked to sign in on the Groups page',async({page})=>{
 await page.route(base+'/**',route=>route.fulfill({json:{}}));
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Sign in to read with friends'})).toBeVisible();
});
test('signing out while group copies sync shows no permission error',async({page})=>{
 await page.route(base+'/**',async route=>{
  const url=decodeURIComponent(route.request().url());
  if(url.includes('/auth/v1/user'))return route.fulfill({json:user});
  if(url.includes('/rest/v1/libraries'))return route.fulfill({json:{data:{papers:[mine],goals:[]}}});
  // The sync's request lands after sign-out and is refused, as Supabase does for signed-out visitors.
  if(url.includes('/rest/v1/group_shares')){await new Promise(r=>setTimeout(r,600));return route.fulfill({status:401,json:{code:'42501',message:'permission denied for table group_shares'}});}
  return route.fulfill({json:[]});
 });
 await page.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key,session});
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Sign out',exact:true})).toBeVisible();
 await page.evaluate(key=>{localStorage.removeItem(key);const channel=new BroadcastChannel(key);channel.postMessage({event:'SIGNED_OUT',session:null});setTimeout(()=>channel.close(),100);},key);
 await expect(page.getByRole('button',{name:'Log in',exact:true})).toBeVisible();
 await page.waitForTimeout(1200);
 await expect(page.getByRole('alert')).toHaveCount(0);
});
test('your user ID is shown and people can be found by searching, like GitHub',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await expect(page.getByLabel('Your user ID')).toHaveText('@reader_0001');
 await expect(page.getByRole('button',{name:'Accept Bob Byte'})).toBeVisible();
 await expect(page.getByText('@ada_lovelace')).toBeVisible();
 const search=page.getByLabel('Search people by user ID, name, or email');
 await search.fill('@bo');
 await expect(page.locator('.people-results').getByRole('button',{name:'Accept Bob Byte'})).toBeVisible();
 await search.fill('@de');
 await page.getByRole('button',{name:'Add Dee Dram'}).click();
 await expect(page.getByRole('status')).toContainText('Friend request sent to Dee Dram');
 await expect(page.locator('.people-results').getByText('Requested')).toBeVisible();
 await expect(page.getByText('waiting for them [1]')).toBeVisible();
 await search.fill('ada');
 await expect(page.locator('.people-results').getByText('Friends')).toBeVisible();
 await search.fill('zed');
 await expect(page.getByText('Nobody matches “zed”')).toBeVisible();
 await search.fill('friend@example.test');
 await page.getByRole('button',{name:'Add',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Friend request sent');
 await page.getByRole('button',{name:'Change',exact:true}).click();
 await page.getByLabel('New user ID').fill('no');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('3-20 characters');
 await page.getByLabel('New user ID').fill('@Reader_One');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Your user ID is now @reader_one');
 await page.screenshot({path:'test-results/user-id.png'});
 expect(calls).toEqual([['request_friend',{target:'dee_dram'}],['request_friend',{target:'friend@example.test'}],['set_handle',{wanted:'reader_one'}]]);
});
test('a friendship made today reads "New friends"',async({page})=>{
 await mock(page,[]);
 await page.route(base+'/rest/v1/rpc/friend_profile',route=>route.fulfill({json:{hidden:false,since:new Date().toISOString(),papers:1,read:0,reading:0,to_read:1,topics:[]}}));
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await page.getByRole('button',{name:"View Ada Lovelace's profile"}).click();
 const since=page.locator('.friend-since');
 await expect(since).toContainText('New friends');
 await expect(since).not.toContainText('Friends for');
});
test('before groups.sql is re-run, exact user IDs can still be added',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.route(base+'/rest/v1/rpc/search_profiles',route=>route.fulfill({status:404,json:{code:'PGRST202',message:'Could not find the function public.search_profiles(query) in the schema cache'}}));
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await page.getByLabel('Search people by user ID, name, or email').fill('@Dee_Dram');
 await expect(page.getByText('Search needs the latest')).toBeVisible();
 await page.getByRole('button',{name:'Send request to @dee_dram'}).click();
 await expect(page.getByRole('status')).toContainText('Friend request sent to @dee_dram');
 expect(calls).toEqual([['request_friend',{target:'dee_dram'}]]);
});
test("a friend's profile shows reading stats, topics, friendship age, and a fun fact",async({page})=>{
 const calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await page.getByRole('button',{name:"View Ada Lovelace's profile"}).click();
 const dialog=page.getByRole('dialog',{name:"Ada Lovelace's profile"});
 await expect(dialog.getByRole('list',{name:'Reading stats'})).toContainText('9read');
 await expect(dialog).toContainText('Friends for');
 await expect(dialog).toContainText('Citation collector');
 await expect(dialog).toContainText('last finished Nov 20, 2026');
 await expect(dialog).toContainText('In common with you: Memory.');
 await expect(dialog).toContainText('Groups together: Memory club, Ada');
 await expect(dialog.locator('.fun-fact p')).not.toBeEmpty();
 const first=await dialog.locator('.fun-fact p').textContent();
 await dialog.getByRole('button',{name:'Another one'}).click();
 await expect(dialog.locator('.fun-fact p')).not.toHaveText(first);
 await page.screenshot({path:'test-results/friend-profile.png'});
 await dialog.getByRole('button',{name:'Done'}).click();
 await page.getByLabel('Show my reading stats to friends').uncheck();
 await expect(page.getByLabel('Show my reading stats to friends')).not.toBeChecked();
 expect(calls).toEqual([['set_stats_hidden',{hide:true}]]);
 expect(errors).toEqual([]);
});
test('the + button shares library papers, or a new paper, into the open group',async({page})=>{
 const calls=[];
 await mock(page,calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByText('10/10 versions')).toBeVisible();
 await page.screenshot({path:'test-results/groups-split.png'});
 await page.getByRole('button',{name:'Add papers to Memory club'}).click();
 const dialog=page.getByRole('dialog',{name:'Add papers to Memory club'});
 // Same picker as projects: already-shared papers are greyed out; sharing choices collapse to one line.
 await expect(dialog.getByRole('checkbox',{name:/Efficient Memory Systems for Training/})).toBeDisabled();
 await expect(dialog.getByRole('checkbox',{name:/Efficient Memory Systems for Training/})).toBeChecked();
 await expect(dialog.getByText('Sharing with each paper:')).toContainText('summary + PDF, notes, ratings');
 await expect(dialog).toContainText('use Unshare on its tile');
 await dialog.getByLabel('Search your library').fill('spar work');
 await expect(dialog.getByRole('listitem')).toHaveCount(1);
 await dialog.getByRole('checkbox',{name:/Tensor Compilers for Sparse Workloads/}).check();
 await page.screenshot({path:'test-results/group-picker.png'});
 await dialog.getByRole('button',{name:'Add 1 paper'}).click();
 await expect.poll(()=>calls.length).toBe(1);
 await expect(dialog).toHaveCount(0);
 expect(calls[0]).toMatchObject({target:'g1',library_paper_id:'lib-2',keys:['arxiv:2301.00001','title:tensor compilers for sparse workloads']});
 await page.getByRole('button',{name:'Add papers to Memory club'}).click();
 await page.getByRole('dialog',{name:'Add papers to Memory club'}).getByRole('button',{name:'New paper'}).click();
 await page.getByLabel('Paper title').fill('A Brand New Paper on Memory Disaggregation');
 await page.getByRole('button',{name:'Add paper',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('added to your library and shared with the group');
 expect(calls[1]).toMatchObject({target:'g1',snapshot:{title:'A Brand New Paper on Memory Disaggregation'}});
});
test('admins manage people and versions; members cannot',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 const info=page.getByRole('dialog',{name:'Memory club'});
 const members=info.getByRole('list',{name:'Members'});
 await expect(info.getByRole('button',{name:'Delete group'})).toBeVisible();
 // In Memory club I am the owner: Ada is an admin, the rest are members.
 await expect(members.getByRole('listitem').filter({hasText:'Ada Lovelace'})).toContainText('admin');
 await expect(page.getByRole('button',{name:'Make Ada Lovelace a member'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Remove Ada Lovelace from group'})).toBeVisible();
 await page.getByRole('button',{name:'Make Reader 2 an admin'}).click();
 await expect(page.getByRole('status')).toContainText('Reader 2 is now an admin');
 expect(calls).toEqual([['set_member_role',{target:'g1',member:others[0],new_role:'admin'}]]);
 await page.screenshot({path:'test-results/group-info.png'});
 await info.getByRole('button',{name:'Done'}).click();
 const tile=page.getByRole('article',{name:'Efficient Memory Systems for Training'});
 await tile.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(tile.getByRole('button',{name:'Take down'})).toBeVisible();
 await page.screenshot({path:'test-results/roles-owner.png'});
 // In Ada's circle I am a plain member.
 await page.getByRole('tab',{name:/Ada's circle/}).click();
 await expect(page.getByRole('heading',{name:"Ada's circle"})).toBeVisible();
 await expect(page.getByRole('article')).toHaveCount(0); // never Memory club's tiles
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 const circle=page.getByRole('dialog',{name:"Ada's circle"});
 await expect(circle.getByRole('list',{name:'Members'}).getByRole('button')).toHaveCount(0);
 await expect(circle.getByRole('button',{name:'Add people'})).toHaveCount(0);
 await expect(circle.getByRole('button',{name:'Leave group'})).toBeVisible();
 await expect(circle.getByRole('button',{name:'Delete group'})).toHaveCount(0);
 await expect(circle.getByText("You're a member: you can share papers and leave.")).toBeVisible();
 await page.screenshot({path:'test-results/roles-member.png'});
});
test('new friend requests show a badge, a bell, and a pop-up once',async({page})=>{
 const pending=[{requester:bob,addressee:me,status:'pending',created_at:'2026-11-30T00:00:00Z'}];
 await mock(page,[],[],{pending,seen:false});
 await page.goto('/');
 const toast=page.getByRole('status',{name:'New friend request'});
 await expect(toast).toContainText('Bob Byte (@bob_byte) wants to be friends.');
 await expect(page.getByLabel('1 pending friend request').first()).toBeVisible();
 await expect(page.getByRole('button',{name:/^Friends/})).toContainText('1');
 await page.waitForTimeout(400);await page.screenshot({path:'test-results/request-toast.png'});
 await toast.getByRole('button',{name:'View'}).click();
 await expect(toast).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Accept Bob Byte'})).toBeVisible();
 // Already seen: no pop-up after a reload, but the badge stays until answered.
 await page.reload();
 await expect(page.getByRole('button',{name:/^Friends/})).toContainText('1');
 await page.waitForTimeout(500);
 await expect(toast).toHaveCount(0);
 // Another request arrives; returning to the tab checks right away.
 pending.push({requester:ada,addressee:me,status:'pending',created_at:'2026-12-01T00:00:00Z'});
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(toast).toContainText('Ada Lovelace (@ada_lovelace) wants to be friends.');
 await expect(page.getByRole('button',{name:/^Friends/})).toContainText('2');
});
test('the account dialog shows who is signed in and a summary',async({page})=>{
 await mock(page,[]);
 await page.goto('/');
 // The sidebar shows the user ID, with the email in smaller text below it.
 const sidebarAccount=page.locator('.profile');
 await expect(sidebarAccount.locator('strong')).toHaveText('@reader_0001');
 await expect(sidebarAccount.locator('small')).toHaveText('reader@example.test');
 await sidebarAccount.click();
 const dialog=page.getByRole('dialog',{name:'Account'});
 await expect(dialog).toContainText('Reader One');
 await expect(dialog).toContainText('reader@example.test');
 await expect(dialog).toContainText('@reader_0001');
 await expect(dialog).toContainText('Google');
 await expect(dialog.getByRole('list',{name:'Your workspace'})).toContainText('2papers');
 await expect(dialog.getByRole('list',{name:'Your workspace'})).toContainText('10friends');
 await page.screenshot({path:'test-results/account.png'});
 await dialog.getByRole('button',{name:'Friends & user ID'}).click();
 await expect(page.getByLabel('Your user ID')).toHaveText('@reader_0001');
});
test('add people from a searchable pop-up; friends in a shared group cannot be removed',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 await page.getByRole('dialog',{name:'Memory club'}).getByRole('button',{name:'Add people'}).click();
 const picker=page.getByRole('dialog',{name:'Add people to Memory club'});
 await expect(picker.getByRole('listitem').filter({hasText:'Ada Lovelace'})).toContainText('In this group');
 await picker.getByLabel('Search friends').fill('@cara');
 await expect(picker.getByRole('listitem')).toHaveCount(1);
 await page.screenshot({path:'test-results/friend-picker.png'});
 await picker.getByRole('button',{name:'Add Cara Cache'}).click();
 await expect(picker.getByRole('listitem').filter({hasText:'Cara Cache'})).toContainText('Added');
 expect(calls).toEqual([['add_group_member',{target:'g1',friend:cara}]]);
 await picker.getByRole('button',{name:'Done'}).click();
 // Unfriending: blocked while sharing a group, allowed otherwise.
 await page.getByRole('button',{name:/^Friends/}).click();
 await page.getByRole('button',{name:'Remove friend Ada Lovelace'}).click();
 const blocked=page.getByRole('dialog',{name:'Can’t remove this friend'});
 await expect(blocked).toContainText('You and Ada Lovelace are both in the group “Memory club”');
 await blocked.getByRole('button',{name:'OK'}).click();
 await page.getByRole('button',{name:'Remove friend Cara Cache'}).click();
 await page.getByRole('dialog',{name:'Remove friend?'}).getByRole('button',{name:'Remove friend'}).click();
 await expect.poll(()=>calls.at(-1)).toEqual(['remove_friend',{other:cara}]);
});
test('invite by email from a group: sent, or a link to send yourself',async({page})=>{
 const calls=[];
 await mock(page,[],calls,{emailWorks:false});
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 await page.getByRole('dialog',{name:'Memory club'}).getByRole('button',{name:'Invite by email'}).click();
 const dialog=page.getByRole('dialog',{name:'Invite by email'});
 await expect(dialog).toContainText('pleasejoin@papertrail.blog');
 await dialog.getByLabel('Email to invite').fill('New.Reader@Example.test');
 await dialog.getByRole('button',{name:'Send invite'}).click();
 // Email sending isn't set up: the invite still works through its link.
 const fallback=dialog.getByRole('status');
 await expect(fallback).toContainText("Invite ready, but the email didn't go out.");
 await expect(fallback).toContainText('Email sending is not set up yet.');
 const mailto=await fallback.getByRole('link',{name:'Open in email app'}).getAttribute('href');
 expect(mailto).toMatch(/^mailto:new\.reader%40example\.test\?subject=/);
 expect(decodeURIComponent(mailto)).toContain('/?invite=tok-1');
 expect(decodeURIComponent(mailto)).toContain('the group “Memory club”');
 await page.screenshot({path:'test-results/invite-fallback.png'});
 expect(calls.slice(0,2)).toEqual([['create_invite',{invite_email:'New.Reader@Example.test',invite_kind:'group',invite_target:'g1'}],['send-invite',{invite_id:'inv-1'}]]);
});
test('invite by email from the Friends page sends the email',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await page.getByRole('button',{name:'Invite by email'}).click();
 const dialog=page.getByRole('dialog',{name:'Invite by email'});
 await dialog.getByLabel('Email to invite').fill('pal@example.test');
 await dialog.getByRole('button',{name:'Send invite'}).click();
 await expect(dialog.getByRole('status')).toHaveText('Invite emailed to pal@example.test.');
 expect(calls[0]).toEqual(['create_invite',{invite_email:'pal@example.test',invite_kind:'friend',invite_target:null}]);
});
test('opening an invite link while signed in joins and opens the group',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/?invite=tok-9');
 await expect(page.getByRole('status').filter({hasText:'joined'})).toContainText("You joined the group “Ada's circle” and are now friends with Ada Lovelace.");
 expect(calls.find(c=>c[0]==='accept_invite')).toEqual(['accept_invite',{invite_token:'tok-9'}]);
 await expect(page.getByRole('heading',{name:"Ada's circle"})).toBeVisible();
 expect(new URL(page.url()).search).toBe('');
});
test('opening an invite link signed out keeps it and asks to sign in',async({page})=>{
 await page.route(base+'/**',route=>route.request().url().includes('/auth/v1/settings')?route.fulfill({json:{external:{google:true}}}):route.fulfill({json:{}}));
 await page.goto('/?invite=tok-7');
 await expect(page.getByRole('dialog',{name:'Log in'})).toContainText("You've been invited to papertrail.");
 expect(new URL(page.url()).search).toBe('');
 expect(await page.evaluate(()=>sessionStorage.getItem('papertrail-invite'))).toBe('tok-7');
});
test('a group meeting time shows a clock; admins change it in a pop-up',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 const summary=page.getByLabel('Meeting time').first();
 await expect(summary).toContainText('Next meeting Thu, Jan 10');
 await expect(summary).toContainText('one paper each');
 await expect(summary.getByRole('link',{name:'Join'})).toHaveCount(0);
 await summary.getByRole('button',{name:/Show details/}).click();
 await expect(summary.getByRole('img',{name:/Meets at/})).toBeVisible();
 await expect(summary.getByRole('link',{name:'Join'})).toHaveAttribute('href','https://meet.example/club');
 await expect(page.getByRole('tab',{name:/Memory club/})).toContainText('Thu, Jan 10');
 await page.screenshot({path:'test-results/meeting-open.png'});
 await summary.getByRole('button',{name:'Hide meeting details'}).click();
 await expect(summary.getByRole('link',{name:'Join'})).toHaveCount(0);
 await page.screenshot({path:'test-results/meeting-closed.png'});
 await summary.getByRole('button',{name:/Show details/}).click();
 await summary.getByRole('button',{name:'Change'}).click();
 const editor=page.getByRole('dialog',{name:'Meeting time for Memory club'});
 await editor.getByText('Every week',{exact:true}).click();
 await editor.getByLabel('Day of the week').selectOption('Monday');
 await editor.getByLabel('Start time').fill('09:30');
 await editor.getByLabel('Time zone').selectOption('Europe/London');
 await editor.getByRole('button',{name:'Save meeting'}).click();
 await expect(editor).toHaveCount(0);
 expect(calls.find(c=>c[0]==='set_group_meeting')).toEqual(['set_group_meeting',{target:'g1',meeting:{repeat:'weekly',weekday:1,time:'09:30',duration:60,tz:'Europe/London',link:'https://meet.example/club',note:'one paper each'}}]);
 // Plain members see the meeting but can't change it.
 await page.getByRole('tab',{name:/Ada's circle/}).click();
 await expect(page.getByRole('button',{name:'Set a meeting time'})).toHaveCount(0);
});
test('admins rename a group from Group info',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 const info=page.getByRole('dialog',{name:'Memory club'});
 await info.getByRole('button',{name:'Rename group'}).click();
 await info.getByLabel('New group name').fill('Memory & compilers club');
 await info.getByRole('button',{name:'Save name'}).click();
 await expect.poll(()=>calls.find(c=>c[0]==='rename')).toEqual(['rename','g1',{name:'Memory & compilers club'}]);
 await info.getByRole('button',{name:'Done'}).click();
 // Plain members get no pencil.
 await page.getByRole('tab',{name:/Ada's circle/}).click();
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 await expect(page.getByRole('dialog',{name:"Ada's circle"}).getByRole('button',{name:'Rename group'})).toHaveCount(0);
});
test('groups suggest library papers to share by abstract similarity',async({page})=>{
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 const ideas=page.locator('.group-suggest li');
 await expect(ideas).toHaveCount(1);
 await expect(ideas.first()).toContainText('Tensor Compilers for Sparse Workloads');
 await expect(ideas.first()).toContainText('% match');
 // Match % and terms sit on their own line, below the title.
 const [t,m]=await Promise.all([ideas.first().locator('strong').boundingBox(),ideas.first().locator('small').boundingBox()]);
 expect(m.y).toBeGreaterThanOrEqual(t.y+t.height-1);
 // Suggestions sit below the shared papers.
 const [papersBox,suggestBox]=await Promise.all([page.locator('.shared-grid').boundingBox(),page.locator('.group-suggest').boundingBox()]);
 expect(suggestBox.y).toBeGreaterThan(papersBox.y+papersBox.height-1);
 await page.screenshot({path:'test-results/group-suggest.png'});
 // "Share…" opens the usual share pop-up with its checklist.
 await ideas.first().getByRole('button',{name:'Share Tensor Compilers for Sparse Workloads…'}).click();
 const dialog=page.getByRole('dialog',{name:'Share with a group'});
 await expect(dialog.getByRole('checkbox',{name:/Personal notes/})).toBeChecked();
 await dialog.getByRole('button',{name:'Done'}).click();
 // The + pop-up sorts by similarity and shows the match.
 await page.getByRole('button',{name:'Add papers to Memory club'}).click();
 await expect(page.getByRole('dialog',{name:'Add papers to Memory club'}).locator('.picker-row').filter({hasText:'Tensor Compilers'}).locator('.match-tag')).toContainText('% match');
});
test('more than 10 shared papers collapse into one deck per person',async({page})=>{
 await mock(page,[],[],{extraTiles:10});
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByText('shared papers')).toBeVisible();
 await expect(page.locator('.shared-grid')).toHaveCount(0);
 const adaDeck=page.getByRole('button',{name:/^Ada Lovelace's shared papers: \d+$/});
 // Ada shared 8 of the extras plus 2 originals.
 await expect(adaDeck).toHaveAccessibleName("Ada Lovelace's shared papers: 10");
 await expect(adaDeck).toContainText('FlashAttention'); // her newest share (Nov 20) is on top
 // The stack shows the count: one card for 1 paper, one behind for 2, two behind for 3 or more.
 await expect(adaDeck).toHaveClass(/stack-3/);
 for(const d of await page.locator('.deck-card').all()){const n=Number((await d.getAttribute('aria-label')).match(/(\d+)$/)[1]);await expect(d).toHaveClass(new RegExp(`stack-${Math.min(n,3)}`));}
 expect(await page.locator('.deck-card.stack-1').first().evaluate(el=>getComputedStyle(el).boxShadow).catch(()=>'none')).toBe('none');
 await page.screenshot({path:'test-results/decks.png'});
 await adaDeck.click();
 const deck=page.getByRole('dialog',{name:"Ada Lovelace's shared papers (10)"});
 await expect(deck.locator('.shared-tile')).toHaveCount(10);
 // Each tile opens on Ada's version.
 await expect(deck.locator('.shared-tile').first()).toContainText("Ada Lovelace's version");
 await deck.getByLabel('Search these papers').fill('systol spar');
 await expect(deck.locator('.shared-tile')).toHaveCount(1);
 await expect(deck).toContainText('1 of 10 match');
 await page.screenshot({path:'test-results/deck-modal.png'});
 await deck.getByRole('button',{name:'Done'}).click();
 // Switch to every tile and back.
 await page.getByRole('tab',{name:'All papers'}).click();
 await expect(page.locator('.shared-grid .shared-tile')).toHaveCount(12);
 await page.getByRole('tab',{name:'By person'}).click();
 await expect(page.locator('.deck-card').first()).toBeVisible();
});
test('By person | All papers is always there; the default depends on the number of papers',async({page})=>{
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 // 2 papers: tiles by default, decks on request.
 await expect(page.getByRole('tab',{name:'All papers'})).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.shared-grid .shared-tile')).toHaveCount(2);
 await page.getByRole('tab',{name:'By person'}).click();
 await expect(page.locator('.deck-card').first()).toBeVisible();
 await expect(page.locator('.shared-grid')).toHaveCount(0);
});
test('Group info sets my default view; above 25 papers it is always by person',async({page})=>{
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByRole('tab',{name:'All papers'})).toHaveAttribute('aria-selected','true');
 await page.getByRole('button',{name:'Group info',exact:true}).click();
 const info=page.getByRole('dialog',{name:'Memory club'});
 await expect(info.getByRole('radio',{name:'Automatic'})).toBeChecked();
 await info.getByText('By person',{exact:true}).click();
 await expect(info).toContainText('One deck per person, whatever the number of papers.');
 await page.screenshot({path:'test-results/view-pref.png'});
 await info.getByRole('button',{name:'Done'}).click();
 await expect(page.getByRole('tab',{name:'By person'})).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.deck-card').first()).toBeVisible();
 // Remembered after a reload.
 await page.reload();
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.locator('.deck-card').first()).toBeVisible();
});
test('above 25 shared papers only the by-person view is offered',async({page})=>{
 await mock(page,[],[],{extraTiles:25});
 await page.addInitScript(()=>localStorage.setItem('papertrail-group-view-11111111-1111-4111-8111-111111111111-g1','all'));
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByText('More than 25 papers: shown by person.')).toBeVisible();
 await expect(page.getByRole('tab',{name:'All papers'})).toHaveCount(0);
 await expect(page.locator('.deck-card').first()).toBeVisible();
});
test('New group opens a pop-up to name it, pick friends, a default view and a meeting',async({page})=>{
 const calls=[];await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await page.getByRole('button',{name:'New group',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'New group'});
 await expect(dialog.getByRole('button',{name:'Create group'})).toBeDisabled();
 await dialog.getByLabel('Group name').fill('Compilers circle');
 await dialog.getByLabel('Search friends').fill('cara');
 await dialog.getByRole('checkbox',{name:'Add Cara Cache'}).check();
 await dialog.getByLabel('Search friends').fill('');
 await dialog.getByRole('checkbox',{name:'Add Ada Lovelace'}).check();
 await expect(dialog).toContainText('2 selected');
 await dialog.screenshot({path:'test-results/new-group.png'});
 await dialog.getByText('By person',{exact:true}).click();
 await dialog.getByText('Set a meeting time next').click();
 await dialog.getByRole('button',{name:'Create group'}).click();
 await expect(dialog).toHaveCount(0);
 // The new group is selected and the meeting editor is for it, not the group that was open before.
 await expect(page.getByRole('tab',{name:/Compilers circle/})).toHaveAttribute('aria-selected','true');
 const editor=page.getByRole('dialog',{name:'Meeting time for Compilers circle'});
 await editor.getByRole('button',{name:'Save meeting'}).click();
 await expect(editor).toHaveCount(0);
 expect(calls.find(c=>c[0]==='set_group_meeting')[1].target).toBe('g9');
 expect(calls.filter(c=>c[0]==='create_reading_group')).toEqual([['create_reading_group',{group_name:'Compilers circle'}]]);
 expect(calls.filter(c=>c[0]==='add_group_member').map(c=>c[1].friend).sort()).toEqual([ada,cara].sort());
 expect(await page.evaluate(()=>Object.entries(localStorage).find(([k])=>k.endsWith('-g9'))?.[1])).toBe('people');
 await expect(page.getByRole('status')).toContainText('Created “Compilers circle” with 2 friends');
});
test('on a phone the group list and the open group are two screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Toggle navigation'}).click();
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 // First the list, without the group's papers.
 await expect(page.getByRole('tab',{name:/Ada's circle/})).toBeVisible();
 await expect(page.getByRole('button',{name:'Group info',exact:true})).toBeHidden();
 await page.getByRole('tab',{name:/Ada's circle/}).click();
 // Then the group on its own, with a way back.
 await expect(page.getByRole('heading',{name:"Ada's circle"})).toBeVisible();
 await expect(page.getByRole('tab',{name:/Memory club/})).toBeHidden();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await expect(page.locator('.sidebar.visible')).toHaveCount(0);
 await page.waitForTimeout(400); // let the menu finish sliding away
 await page.screenshot({path:'test-results/mobile-group.png'});
 await page.getByRole('button',{name:'All groups'}).click();
 await expect(page.getByRole('tab',{name:/Memory club/})).toBeVisible();
 await expect(page.getByRole('heading',{name:"Ada's circle"})).toBeHidden();
 await page.screenshot({path:'test-results/mobile-list.png'});
});
