import {test,expect} from '@playwright/test';
import {createRequire} from 'module';
const require=createRequire(import.meta.url);
// Local mode: projects live in the browser's library, no account needed.
test('a project runs from a template through its workflow, links, papers, and snapshots',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await expect(page.getByRole('heading',{name:'No projects yet'})).toBeVisible();
 await page.getByRole('button',{name:'New project'}).first().click();
 const create=page.getByRole('dialog',{name:'New project'});
 await create.getByLabel('Project name').fill('CIM attention study');
 await create.getByText('Course project',{exact:true}).click();
 await page.screenshot({path:'test-results/project-new.png'});
 await create.getByRole('button',{name:'Create project'}).click();
 await expect(page.getByRole('heading',{name:'CIM attention study'})).toBeVisible();

 // Workflow from the template, starting at stage 1.
 const stages=page.getByRole('list',{name:'Workflow stages'});
 await expect(stages.getByRole('listitem')).toHaveCount(5);
 await expect(stages.locator('[aria-current=step]')).toContainText('Proposal');
 await page.getByRole('checkbox',{name:'Pick the topic'}).check();
 await expect(page.getByText('1/11',{exact:true})).toBeVisible();
 await stages.getByRole('button',{name:/Implementation/}).click();
 await page.getByRole('button',{name:'Make this the current stage'}).click();
 await expect(stages.locator('[aria-current=step]')).toContainText('Implementation');
 await page.getByLabel('New task for Implementation').fill('Profile the attention kernel');
 await page.getByRole('button',{name:'Add',exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'Profile the attention kernel'})).toBeVisible();

 // A Google Slides deck: recognized, linked, and previewed from its deck id.
 await page.getByLabel('Link URL').fill('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit#slide=id.p');
 await page.getByLabel('Link label').fill('Group meeting deck');
 await page.getByRole('button',{name:'Add link'}).click();
 const deck=page.getByRole('link',{name:/Group meeting deck/});
 await expect(deck).toContainText('Google Slides');
 await expect(deck).toHaveAttribute('target','_blank');
 await page.getByRole('button',{name:'Preview'}).click();
 await expect(page.locator('.slides-embed iframe')).toHaveAttribute('src','https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/embed');
 await page.getByLabel('Link URL').fill('javascript:alert(1)');
 await page.getByRole('button',{name:'Add link'}).click();
 await expect(page.getByText('Use a full http or https link.')).toBeVisible();

 // Papers from the library.
 await page.getByRole('button',{name:'Add papers',exact:true}).click();
 const pick=page.getByRole('dialog',{name:'Add papers to this project'});
 await pick.getByRole('checkbox',{name:/Attention Is All You Need/}).check();
 await pick.getByRole('checkbox',{name:/FlashAttention/}).check();
 // Titles must be readable, not pushed out by a full-width checkbox.
 await expect(pick.getByText('Attention Is All You Need',{exact:true})).toBeInViewport();
 expect(await pick.locator('.paper-checklist').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.screenshot({path:'test-results/project-papers.png'});
 await pick.getByRole('button',{name:'Add 2 papers'}).click();
 await expect(page.getByRole('button',{name:/^Attention Is All You Need/})).toBeVisible();
 // Papers already in the project are greyed out; partial words search the rest.
 await page.getByRole('button',{name:'Add papers',exact:true}).click();
 const again=page.getByRole('dialog',{name:'Add papers to this project'});
 await expect(again.getByRole('checkbox',{name:/Attention Is All You Need/})).toBeDisabled();
 await expect(again.getByRole('checkbox',{name:/Attention Is All You Need/})).toBeChecked();
 await again.getByLabel('Search your library').fill('low rank');
 await expect(again.getByRole('listitem')).toHaveCount(1);
 await expect(again.getByRole('listitem')).toContainText('LoRA');
 await again.getByLabel('Search your library').fill('effic attent');
 await expect(again.getByRole('listitem')).toContainText('FlashAttention');
 await again.getByRole('button',{name:'Cancel'}).click();
 // Removing goes through the ⋯ menu, with a confirmation.
 await page.getByRole('button',{name:'More actions for FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness'}).click();
 await page.getByRole('menuitem',{name:'Remove from project'}).click();
 await page.getByRole('dialog',{name:'Remove this paper?'}).getByRole('button',{name:'Remove'}).click();
 await expect(page.getByText('papers [1]')).toBeVisible();
 await page.getByRole('button',{name:'Add papers',exact:true}).click();
 await page.getByRole('dialog',{name:'Add papers to this project'}).getByRole('checkbox',{name:/FlashAttention/}).check();
 await page.getByRole('dialog',{name:'Add papers to this project'}).getByRole('button',{name:'Add 1 paper'}).click();
 await expect(page.getByText('papers [2]')).toBeVisible();
 // Long paper lists scroll inside the panel instead of stretching the page.
 expect(await page.locator('.project-papers').evaluate(el=>getComputedStyle(el).overflowY)).toBe('auto');
 expect(await page.locator('.project-papers').evaluate(el=>parseFloat(getComputedStyle(el).maxHeight))).toBeLessThanOrEqual(340);

 // A snapshot records today's state plus notes and links.
 await page.getByRole('button',{name:'Take snapshot'}).click();
 const snap=page.getByRole('dialog',{name:'Take a snapshot'});
 await snap.getByLabel('Snapshot title').fill('Week 1 check-in');
 await snap.getByLabel('Summary').fill('Prototype runs end to end.');
 await snap.getByLabel('Next steps').fill('Measure energy. Compare with the GPU baseline.');
 await snap.getByLabel('Link 1 URL').fill('https://docs.google.com/presentation/d/1WeekOneDeckXYZ/edit');
 await snap.getByLabel('Link 1 label').fill('Week 1 slides');
 await snap.getByRole('button',{name:'Add a link'}).click();
 await snap.getByLabel('Link 2 URL').fill('https://github.com/example/cim-attention');
 await snap.getByRole('button',{name:'Save snapshot'}).click();
 const card=page.getByRole('listitem',{name:'Snapshot Week 1 check-in'});
 await expect(card).toContainText('stage 3/5 · Implementation');
 await expect(card).toContainText('1/12 tasks');
 await expect(card).toContainText('1/2 papers read');
 await expect(card).toContainText('Measure energy.');
 await expect(card.getByRole('link',{name:/Week 1 slides/})).toBeVisible();
 await expect(card.getByRole('link',{name:/GitHub/})).toBeVisible();
 await page.screenshot({path:'test-results/project.png',fullPage:true});

 // Later work does not rewrite the snapshot, and everything survives a reload.
 await stages.getByRole('button',{name:/Proposal/}).click();
 await page.getByRole('checkbox',{name:'Write the proposal'}).check();
 await expect(card).toContainText('1/12 tasks');
 await page.reload();
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await expect(page.getByRole('heading',{name:'CIM attention study'})).toBeVisible();
 await expect(page.getByRole('listitem',{name:'Snapshot Week 1 check-in'})).toContainText('1/12 tasks');
 await expect(page.getByText('2/12',{exact:true})).toBeVisible();

 // Removing the example papers keeps the project (its example links just drop out).
 await page.getByRole('button',{name:'Settings & imports'}).click();
 await page.getByRole('button',{name:'Remove examples'}).click();
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await expect(page.getByRole('heading',{name:'CIM attention study'})).toBeVisible();
 await expect(page.getByText('papers [0]')).toBeVisible();

 // Edit the workflow, then delete the project.
 await page.getByRole('button',{name:'Edit',exact:true}).click();
 const edit=page.getByRole('dialog',{name:'Edit project'});
 await edit.getByLabel('Stage 5 name').fill('Final talk');
 await edit.getByRole('button',{name:'Save project'}).click();
 await expect(stages).toContainText('Final talk');
 await page.getByRole('button',{name:'Delete project'}).click();
 await page.getByRole('dialog',{name:'Delete this project?'}).getByRole('button',{name:'Delete project'}).click();
 await expect(page.getByRole('heading',{name:'No projects yet'})).toBeVisible();
 expect(errors).toEqual([]);
});
test('paper cards show project tags; several projects collapse into a list',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 async function project(name,papers){
  await page.getByRole('button',{name:'Projects',exact:true}).click();
  await page.getByRole('button',{name:'New project'}).first().click();
  const create=page.getByRole('dialog',{name:'New project'});
  await create.getByLabel('Project name').fill(name);
  await create.getByRole('button',{name:'Create project'}).click();
  await expect(page.getByRole('heading',{name})).toBeVisible();
  await page.getByRole('button',{name:'Add papers',exact:true}).click();
  const pick=page.getByRole('dialog',{name:'Add papers to this project'});
  for(const p of papers)await pick.getByRole('checkbox',{name:p}).check();
  await pick.getByRole('button',{name:/^Add \d papers?$/}).click();
 }
 await project('Attention costs',[/Attention Is All You Need/,/FlashAttention/]);
 await project('Memory survey',[/FlashAttention/]);
 await page.getByRole('button',{name:/^Library/}).click();
 // One project: a chip with its name.
 const attention=page.locator('.card-wrap').filter({hasText:'Attention Is All You Need'});
 await expect(attention.getByRole('button',{name:'Open project “Attention costs”'})).toBeVisible();
 // Two projects: "2 projects", which opens the list.
 const flash=page.locator('.card-wrap').filter({hasText:'FlashAttention'});
 await flash.getByRole('button',{name:'2 projects'}).click();
 const menu=page.getByRole('menu',{name:'Projects with this paper'});
 await expect(menu.getByRole('menuitem')).toHaveCount(2);
 await page.screenshot({path:'test-results/project-tags.png'});
 await menu.getByRole('menuitem',{name:/Memory survey/}).click();
 await expect(page.getByRole('heading',{name:'Memory survey'})).toBeVisible();
 // The paper details list every project.
 await page.getByRole('button',{name:/^Library/}).click();
 await flash.locator('.paper-card').click();
 await expect(page.getByRole('dialog',{name:'Paper notes'}).getByRole('button',{name:/Open project/})).toHaveCount(2);
 await page.getByRole('dialog',{name:'Paper notes'}).getByRole('button',{name:'Open project “Attention costs”'}).click();
 await expect(page.getByRole('heading',{name:'Attention costs'})).toBeVisible();
 expect(errors).toEqual([]);
});
test('a project meeting time shows a clock, exports to a calendar, and reminds 15 minutes ahead',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await page.getByRole('button',{name:'New project'}).first().click();
 const create=page.getByRole('dialog',{name:'New project'});
 await create.getByLabel('Project name').fill('Weekly sync');
 await create.getByRole('button',{name:'Create project'}).click();
 // Weekly meeting.
 await page.getByRole('button',{name:'Set a meeting time'}).click();
 const editor=page.getByRole('dialog',{name:'Meeting time for Weekly sync'});
 await editor.getByLabel('Day of the week').selectOption('Thursday');
 await editor.getByLabel('Start time').fill('16:00');
 await editor.getByLabel('Meeting link').fill('https://meet.example/abc');
 await expect(editor).toContainText('Next: Thursdays at 4:00 PM');
 await editor.getByRole('button',{name:'Save meeting'}).click();
 const summary=page.getByLabel('Meeting time');
 await expect(summary).toContainText('Meets Thursdays at 4:00 PM');
 // Collapsed: two lines; expanded: the clock and its buttons.
 await expect(summary.getByRole('img',{name:/Meets at/})).toHaveCount(0);
 await summary.getByRole('button',{name:/Show details/}).click();
 await expect(summary.getByRole('img',{name:/Meets at Thursdays at 4:00 PM/})).toBeVisible();
 await expect(summary.getByRole('link',{name:'Join'})).toHaveAttribute('href','https://meet.example/abc');
 await expect(page.getByRole('tab',{name:/Weekly sync/})).toContainText('Thursdays at 4:00 PM');
 const download=page.waitForEvent('download');
 await summary.getByRole('button',{name:'Add to calendar'}).click();
 const file=await download;
 expect(file.suggestedFilename()).toBe('Weekly sync.ics');
 const ics=require('fs').readFileSync(await file.path(),'utf8');
 expect(ics).toMatch(/RRULE:FREQ=WEEKLY/);expect(ics).toMatch(/TRIGGER:-PT15M/);
 await page.screenshot({path:'test-results/meeting.png'});
 // A one-time meeting 10 minutes from now triggers the reminder.
 const soon=await page.evaluate(()=>{const d=new Date(Date.now()+10*60000),p=n=>String(n).padStart(2,'0');return {date:`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`,time:`${p(d.getHours())}:${p(d.getMinutes())}`};});
 await summary.getByRole('button',{name:'Change'}).click();
 await editor.getByText('One time',{exact:true}).click();
 await editor.getByLabel('Meeting date').fill(soon.date);
 await editor.getByLabel('Start time').fill(soon.time);
 await editor.getByRole('button',{name:'Save meeting'}).click();
 const reminder=page.getByRole('status',{name:'Meeting reminder'});
 await expect(reminder).toContainText(/Weekly sync starts in (9|10|11) min/);
 await expect(reminder.getByRole('link',{name:'Join'})).toBeVisible();
 await page.waitForTimeout(400);await page.screenshot({path:'test-results/meeting-reminder.png'});
 await reminder.getByRole('button',{name:'Dismiss reminder'}).click();
 // Reminded once: a reload doesn't repeat it.
 await page.reload();
 await page.waitForTimeout(500);
 await expect(page.getByRole('status',{name:'Meeting reminder'})).toHaveCount(0);
 expect(errors).toEqual([]);
});
test('rename a project with the pencil',async({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await page.getByRole('button',{name:'New project'}).first().click();
 await page.getByRole('dialog',{name:'New project'}).getByLabel('Project name').fill('Old name');
 await page.getByRole('dialog',{name:'New project'}).getByRole('button',{name:'Create project'}).click();
 await page.getByRole('button',{name:'Rename project'}).click();
 await page.getByLabel('New project name').fill('Sparse systolic study');
 await page.getByLabel('New project name').press('Enter');
 await expect(page.getByRole('heading',{name:'Sparse systolic study'})).toBeVisible();
 await expect(page.getByRole('tab',{name:/Sparse systolic study/})).toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:'Projects',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Sparse systolic study'})).toBeVisible();
 // Escape cancels.
 await page.getByRole('button',{name:'Rename project'}).click();
 await page.getByLabel('New project name').fill('Nope');
 await page.getByLabel('New project name').press('Escape');
 await expect(page.getByRole('heading',{name:'Sparse systolic study'})).toBeVisible();
});
