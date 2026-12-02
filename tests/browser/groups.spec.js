import {test,expect} from '@playwright/test';
// Runs against the auth-test build (AUTH_REGRESSION=1, VITE_SUPABASE_URL=https://papertrail-auth-test.supabase.co).
// Every Supabase request is answered here; no real account or network is used.
test.skip(!process.env.AUTH_REGRESSION,'Requires the isolated auth-test build');
const base='https://papertrail-auth-test.supabase.co';
const key='sb-papertrail-auth-test-auth-token';
const me='11111111-1111-4111-8111-111111111111',ada='22222222-2222-4222-8222-222222222222',bob='33333333-3333-4333-8333-333333333333';
const others=Array.from({length:8},(_,i)=>`4444444${i}-4444-4444-8444-444444444444`);
const user={id:me,email:'reader@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'google'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
const session={user,access_token:'test-access-token',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600};
const mine={id:'lib-1',title:'Efficient Memory Systems for Training',url:'https://doi.org/10.1145/3000001',authors:'Reader One',year:'2025',venue:'ISCA',status:'Read',groups:['Memory'],takeaway:'My takeaway.',notes:'PRIVATE NOTE',ratings:{Memory:5},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:'2026-01-01'};
const profiles=[{id:me,email:'reader@example.test',display_name:'Reader One',avatar_url:''},{id:ada,email:'ada@example.test',display_name:'Ada Lovelace',avatar_url:''},{id:bob,email:'bob@example.test',display_name:'Bob Byte',avatar_url:''},...others.map((id,i)=>({id,email:`u${i}@example.test`,display_name:`Reader ${i+2}`,avatar_url:''}))];
const snap=(p,extra={})=>({title:p.title,authors:p.authors||'',year:p.year||'',venue:p.venue||'',url:p.url||'',status:p.status||'To read',takeaway:'',methods:'',findings:'',limitations:'',nextSteps:'',abstract:'',topics:[],...extra});
const shares=[
 {group_id:'g1',user_id:me,tile_id:'t1',paper_id:'lib-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'My takeaway.'}),shared_at:'2026-11-01T00:00:00Z'},
 {group_id:'g1',user_id:ada,tile_id:'t1',paper_id:'a-1',paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:'Ada thinks the bandwidth model is the key idea.',status:'Reading'}),shared_at:'2026-11-02T00:00:00Z'},
 ...others.map((id,i)=>({group_id:'g1',user_id:id,tile_id:'t1',paper_id:'o'+i,paper_keys:['doi:10.1145/3000001'],paper:snap(mine,{takeaway:`Reader ${i+2} notes.`}),shared_at:`2026-11-0${i+3>9?9:i+3}T00:00:00Z`})),
 {group_id:'g1',user_id:ada,tile_id:'t2',paper_id:'a-2',paper_keys:['arxiv:2205.14135'],paper:snap({title:'FlashAttention: Fast and Memory-Efficient Exact Attention',url:'https://arxiv.org/abs/2205.14135',year:'2022',venue:'NeurIPS'},{takeaway:'Tiling beats HBM traffic.',topics:['Memory systems']}),shared_at:'2026-11-20T00:00:00Z'},
];
async function mock(page,shareCalls){
 await page.route(base+'/**',async route=>{
  const url=decodeURIComponent(route.request().url());
  if(url.includes('/auth/v1/user'))return route.fulfill({json:user});
  if(url.includes('/rest/v1/libraries'))return route.fulfill({json:{data:{papers:[mine],goals:[]}}});
  if(url.includes('/rest/v1/rpc/share_paper')){shareCalls.push(route.request().postDataJSON());return route.fulfill({json:'t1'});}
  if(url.includes('/rest/v1/profiles'))return route.fulfill({json:profiles});
  if(url.includes('/rest/v1/friendships'))return route.fulfill({json:[{requester:me,addressee:ada,status:'accepted'},{requester:bob,addressee:me,status:'pending'},...others.map(id=>({requester:me,addressee:id,status:'accepted'}))]});
  if(url.includes('/rest/v1/reading_groups'))return route.fulfill({json:[{id:'g1',name:'Memory club',owner_id:me,created_at:'2026-10-01T00:00:00Z'}]});
  if(url.includes('/rest/v1/reading_group_members'))return route.fulfill({json:[me,ada,...others].map(user_id=>({group_id:'g1',user_id}))});
  if(url.includes('/rest/v1/group_shares')){
   if(url.includes('user_id=eq.'))return route.fulfill({json:[]}); // library sync: nothing stale
   if(url.includes('paper_keys=ov.'))return route.fulfill({json:shareCalls.length?shares.slice(0,1):[]});
   return route.fulfill({json:shares});
  }
  return route.fulfill({json:{}});
 });
 await page.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key,session});
}
test('group tiles show each sharer as a circle; picking one shows their version',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await mock(page,[]);
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByRole('tab',{name:/Memory club/})).toHaveAttribute('aria-selected','true');
 await expect(page.getByText('Ada Lovelace').first()).toBeVisible();
 await expect(page.getByRole('button',{name:'Accept Bob Byte'})).toBeVisible();
 const tile=page.getByRole('article',{name:'Efficient Memory Systems for Training'});
 const strip=tile.getByRole('tablist');
 await expect(strip.getByRole('tab')).toHaveCount(10);
 await expect(tile.getByText('10/10')).toBeVisible();
 await expect(strip.getByRole('tab').first()).toHaveAccessibleName('Your version');
 expect(await strip.evaluate(el=>getComputedStyle(el).overflowX)).toBe('auto');
 expect(await strip.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
 await expect(tile.getByText('My takeaway.')).toBeVisible();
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
test('sharing a library paper sends a snapshot without private notes',async({page})=>{
 const calls=[];
 await mock(page,calls);
 await page.goto('/');
 await page.getByRole('button',{name:/Efficient Memory Systems for Training/}).click();
 await page.getByRole('button',{name:'Share with a group'}).click();
 const dialog=page.getByRole('dialog',{name:'Share with a group'});
 await expect(dialog).toContainText('not shared here yet');
 await dialog.getByRole('button',{name:'Share to Memory club'}).click();
 await expect(dialog.getByRole('button',{name:'Unshare from Memory club'})).toBeVisible();
 expect(calls).toHaveLength(1);
 expect(calls[0].target).toBe('g1');
 expect(calls[0].keys).toEqual(['doi:10.1145/3000001','title:efficient memory systems for training']);
 expect(calls[0].snapshot.takeaway).toBe('My takeaway.');
 expect(JSON.stringify(calls[0])).not.toContain('PRIVATE NOTE');
 expect(calls[0].snapshot).not.toHaveProperty('ratings');
});
test('signed-out visitors are asked to sign in on the Groups page',async({page})=>{
 await page.route(base+'/**',route=>route.fulfill({json:{}}));
 await page.goto('/');
 await page.getByRole('button',{name:'Groups',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Sign in to read with friends'})).toBeVisible();
});
