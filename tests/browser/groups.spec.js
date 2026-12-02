import {test,expect} from '@playwright/test';
// Runs against the auth-test build (AUTH_REGRESSION=1, VITE_SUPABASE_URL=https://papertrail-auth-test.supabase.co).
// Every Supabase request is answered here; no real account or network is used.
test.skip(!process.env.AUTH_REGRESSION,'Requires the isolated auth-test build');
const base='https://papertrail-auth-test.supabase.co';
const key='sb-papertrail-auth-test-auth-token';
const me='11111111-1111-4111-8111-111111111111',ada='22222222-2222-4222-8222-222222222222',bob='33333333-3333-4333-8333-333333333333';
const cara='55555555-5555-4555-8555-555555555555';
const others=Array.from({length:8},(_,i)=>`4444444${i}-4444-4444-8444-444444444444`);
const user={id:me,email:'reader@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'google'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const session={user,access_token:'test-access-token',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const second={id:'lib-2',title:'Tensor Compilers for Sparse Workloads',url:'https://arxiv.org/abs/2301.00001',authors:'Reader One',year:'2024',venue:'PLDI',status:'To read',groups:['Compilers'],takeaway:'',notes:'',ratings:{},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:'2026-02-01'};
const mine={id:'lib-1',title:'Efficient Memory Systems for Training',url:'https://doi.org/10.1145/3000001',authors:'Reader One',year:'2025',venue:'ISCA',status:'Read',groups:['Memory'],takeaway:'My takeaway.',notes:'PRIVATE NOTE',ratings:{Memory:5},file:{id:`${'11111111-1111-4111-8111-111111111111'}/annotated.pdf`,name:'annotated.pdf',local:false},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:'2026-01-01'};
const profiles=[{id:me,email:'reader@example.test',display_name:'Reader One',avatar_url:'',handle:'reader_0001'},{id:ada,email:'ada@example.test',display_name:'Ada Lovelace',avatar_url:'',handle:'ada_lovelace'},{id:bob,email:'bob@example.test',display_name:'Bob Byte',avatar_url:'',handle:'bob_byte'},{id:cara,email:'cara@example.test',display_name:'Cara Cache',avatar_url:'',handle:'cara_c'},...others.map((id,i)=>({id,email:`u${i}@example.test`,display_name:`Reader ${i+2}`,avatar_url:''}))];
const snap=(p,extra={})=>({title:p.title,authors:p.authors||'',year:p.year||'',venue:p.venue||'',url:p.url||'',status:p.status||'To read',takeaway:'',methods:'',findings:'',limitations:'',nextSteps:'',abstract:'',topics:[],...extra});
const shares=[
 {group_id:'g1',user_id:me,tile_id:'t1',paper_id:'lib-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'My takeaway.',ratings:{Memory:5}}),shared_at:'2026-11-01T00:00:00Z'},
 {group_id:'g1',user_id:ada,tile_id:'t1',paper_id:'a-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'Ada thinks the bandwidth model is the key idea.',status:'Reading',notes:'Ada: check Table 3 against our numbers.',ratings:{memory:4,Compilers:2},pdf:{path:'22222222-2222-4222-8222-222222222222/ada.pdf',name:'ada.pdf'},include:{notes:true,pdf:true}}),shared_at:'2026-11-02T00:00:00Z'},
 ...others.map((id,i)=>({group_id:'g1',user_id:id,tile_id:'t1',paper_id:'o'+i,paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:`Reader ${i+2} notes.`}),shared_at:`2026-11-0${i+3>9?9:i+3}T00:00:00Z`})),
 {group_id:'g1',user_id:ada,tile_id:'t2',paper_id:'a-2',paper_keys:['arxiv:2205.14135'],paper:snap({title:'FlashAttention: Fast and Memory-Efficient Exact Attention',url:'https://arxiv.org/abs/2205.14135',year:'2022',venue:'NeurIPS'},{takeaway:'Tiling beats HBM traffic.',topics:['Memory systems']}),shared_at:'2026-11-20T00:00:00Z'},
];
async function mock(page,shareCalls,rpcCalls=[],{pending=[{requester:bob,addressee:me,status:'pending',created_at:'2026-11-30T00:00:00Z'}],seen=true}={}){
 await page.route(base+'/**',async route=>{
  const url=decodeURIComponent(route.request().url());
  if(url.includes('/auth/v1/user'))return route.fulfill({json:user});
  if(url.includes('/rest/v1/libraries'))return route.fulfill({json:{data:{papers:[mine,second],goals:[]}}});
  if(url.includes('/rest/v1/rpc/request_friend')){rpcCalls.push(['request_friend',route.request().postDataJSON()]);return route.fulfill({json:'pending'});}
  if(url.includes('/rest/v1/rpc/set_handle')){rpcCalls.push(['set_handle',route.request().postDataJSON()]);return route.fulfill({json:'reader_one'});}
  if(url.includes('/rest/v1/rpc/share_paper')){shareCalls.push(route.request().postDataJSON());return route.fulfill({json:'t1'});}
  if(url.includes('/storage/v1/object/sign/'))return route.fulfill({json:{signedURL:'/object/sign/papers/ada.pdf?token=signed-for-member'}});
  if(url.includes('/rest/v1/profiles'))return route.fulfill({json:profiles});
  if(url.includes('/rest/v1/friendships')&&url.includes('status=eq.pending'))return route.fulfill({json:pending});
  if(url.includes('/rest/v1/friendships'))return route.fulfill({json:[{requester:me,addressee:ada,status:'accepted'},{requester:cara,addressee:me,status:'accepted'},...pending,...others.map(id=>({requester:me,addressee:id,status:'accepted'}))]});
  for(const fn of ['add_group_member','remove_friend'])if(url.includes('/rest/v1/rpc/'+fn)){rpcCalls.push([fn,route.request().postDataJSON()]);return route.fulfill({json:null});}
  if(url.includes('/rest/v1/rpc/set_member_role')){rpcCalls.push(['set_member_role',route.request().postDataJSON()]);return route.fulfill({json:null});}
  if(url.includes('/rest/v1/reading_groups'))return route.fulfill({json:[{id:'g1',name:'Memory club',owner_id:me,created_at:'2026-10-01T00:00:00Z'},{id:'g2',name:"Ada's circle",owner_id:ada,created_at:'2026-10-02T00:00:00Z'}]});
  if(url.includes('/rest/v1/reading_group_members'))return route.fulfill({json:[
   ...[me,ada,...others].map(user_id=>({group_id:'g1',user_id,role:user_id===me||user_id===ada?'admin':'member'})),
   {group_id:'g2',user_id:ada,role:'admin'},{group_id:'g2',user_id:me,role:'member'},{group_id:'g2',user_id:bob,role:'member'}]});
  if(url.includes('/rest/v1/group_shares')){
   if(url.includes('user_id=eq.'))return route.fulfill({json:[]}); // library sync: nothing stale
   if(url.includes('group_id=eq.g2'))return route.fulfill({json:[]});
   if(url.includes('paper_keys=ov.'))return route.fulfill({json:shareCalls.length?shares.slice(0,1):[]});
   return route.fulfill({json:shares});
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
 await expect(page.getByRole('list',{name:'Members'})).toContainText('Ada Lovelace');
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
 await expect(tile.getByText('in your library')).toBeVisible();
 await strip.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(tile.getByText('Ada thinks the bandwidth model is the key idea.')).toBeVisible();
 await expect(tile.getByRole('button',{name:'Unshare'})).toHaveCount(0);
 await tile.getByRole('button',{name:'Read version'}).click();
 await expect(page.getByRole('dialog',{name:"Ada Lovelace's version"})).toContainText('Ada thinks the bandwidth model');
 await page.getByRole('button',{name:'Close dialog'}).click();
 // A paper only a friend has can be pulled into my library, without their notes.
 const other=page.getByRole('article',{name:/FlashAttention/});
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
test('your user ID is shown and friends can be added by user ID',async({page})=>{
 const calls=[];
 await mock(page,[],calls);
 await page.goto('/');
 await page.getByRole('button',{name:/^Friends/}).click();
 await expect(page.getByLabel('Your user ID')).toHaveText('@reader_0001');
 await expect(page.getByRole('button',{name:'Accept Bob Byte'})).toBeVisible();
 await expect(page.getByText('@ada_lovelace')).toBeVisible();
 await page.getByLabel("Friend's user ID or email").fill('@bob_byte');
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
 expect(calls).toEqual([['request_friend',{target:'@bob_byte'}],['set_handle',{wanted:'reader_one'}]]);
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
 await expect(dialog.getByRole('button',{name:'Unshare Efficient Memory Systems for Training'})).toBeVisible();
 await dialog.getByLabel('Search your library').fill('sparse');
 await expect(dialog.getByRole('listitem')).toHaveCount(1);
 await dialog.getByRole('button',{name:'Share Tensor Compilers for Sparse Workloads'}).click();
 await expect.poll(()=>calls.length).toBe(1);
 expect(calls[0]).toMatchObject({target:'g1',library_paper_id:'lib-2',keys:['arxiv:2301.00001','title:tensor compilers for sparse workloads']});
 await dialog.getByRole('button',{name:'New paper'}).click();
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
 const members=page.getByRole('list',{name:'Members'});
 // In Memory club I am the owner: Ada is an admin, the rest are members.
 await expect(members.getByRole('listitem').filter({hasText:'Ada Lovelace'})).toContainText('admin');
 await expect(page.getByRole('button',{name:'Make Ada Lovelace a member'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Remove Ada Lovelace from group'})).toBeVisible();
 await page.getByRole('button',{name:'Make Reader 2 an admin'}).click();
 await expect(page.getByRole('status')).toContainText('Reader 2 is now an admin');
 expect(calls).toEqual([['set_member_role',{target:'g1',member:others[0],new_role:'admin'}]]);
 const tile=page.getByRole('article',{name:'Efficient Memory Systems for Training'});
 await tile.getByRole('tab',{name:"Ada Lovelace's version"}).click();
 await expect(tile.getByRole('button',{name:'Take down'})).toBeVisible();
 await page.screenshot({path:'test-results/roles-owner.png'});
 // In Ada's circle I am a plain member.
 await page.getByRole('tab',{name:/Ada's circle/}).click();
 await expect(page.getByRole('heading',{name:"Ada's circle"})).toBeVisible();
 await expect(page.getByText("You're a member: you can share papers and leave.")).toBeVisible();
 await expect(page.getByRole('article')).toHaveCount(0); // never Memory club's tiles
 await expect(page.getByRole('combobox',{name:'Add a friend to this group'})).toHaveCount(0);
 await expect(members.getByRole('button')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Leave group'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Delete group'})).toHaveCount(0);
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
 await page.getByRole('button',{name:/reader/}).last().click();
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
 await page.getByRole('button',{name:'Add people'}).click();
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
