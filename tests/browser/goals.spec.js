import {test,expect} from '@playwright/test';
import {makePdf} from '../fixtures/pdf.js';
test('goal checklist: pick and add papers, tick off requires PDF and summary',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await expect(page.getByLabel('monthly goal progress')).toBeVisible();
 await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 await page.getByRole('button',{name:'Set a goal'}).click();
 await page.getByLabel('Goal name').fill('Near-memory compute');
 await page.getByLabel('New paper title').fill('PIM survey');await page.getByLabel('New paper title').press('Enter');
 await page.getByRole('checkbox',{name:/LoRA/}).check();
 await expect(page.getByLabel('Papers to finish')).toHaveValue('2');
 await page.getByLabel(/Focus topic/).fill('Memory');
 await page.getByRole('button',{name:'Create goal'}).click();
 const board=page.locator('.goal-item').filter({hasText:'Near-memory compute'});
 await expect(board.locator('.goal-tile')).toHaveCount(2);
 await expect(board).toContainText('Memory');
 await expect(page.locator('.topic-nav')).toContainText('Memory');
 await expect(board).toContainText('0/2');
 await expect(board.locator('.goal-next')).toContainText('PIM survey');
 await board.getByLabel('New paper for Near-memory compute').fill('HBM-PIM');await board.getByRole('button',{name:'Add tile'}).click();
 await expect(board.locator('.goal-tile')).toHaveCount(3);
 await board.getByRole('button',{name:'Complete PIM survey'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Mark complete'}).click();
 await expect(page.getByRole('alert')).toContainText('annotated PDF');
 await page.getByLabel('Annotated PDF',{exact:true}).setInputFiles({name:'pim.pdf',mimeType:'application/pdf',buffer:makePdf()});
 await expect(page.locator('.pdf-import-status')).not.toContainText('Reading PDF metadata');
 await page.getByRole('dialog').getByRole('button',{name:'Mark complete'}).click();
 await expect(page.getByRole('alert')).toContainText('takeaway');
 await page.locator('#takeaway').fill('Processing in memory cuts data movement.');
 await page.getByRole('dialog').getByRole('button',{name:'Mark complete'}).click();
 await page.getByRole('button',{name:'Close dialog'}).click();
 await expect(board).toContainText('1/3');
 await expect(board.locator('.goal-tile.done')).toHaveCount(1);
 await page.reload();await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 await page.getByRole('button',{name:/^Near-memory compute:/}).click();
 await expect(page.locator('.goal-item').filter({hasText:'Near-memory compute'})).toContainText('1/3');
 expect(errors).toEqual([]);
});
test('rate a paper\'s relevance per topic and see the stars on the card and in details',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Add paper',exact:true}).click();
 await page.getByLabel('Paper title').fill('Rated memory paper');
 await page.getByLabel(/Topic groups/).fill('Memory, Compilers');
 await page.getByRole('radiogroup',{name:'Relevance to Memory'}).getByRole('radio',{name:'4 stars'}).click();
 await page.getByRole('radiogroup',{name:'Relevance to Compilers'}).getByRole('radio',{name:'2 stars'}).click();
 await page.getByRole('radiogroup',{name:'Relevance to Compilers'}).getByRole('radio',{name:'2 stars'}).click(); // clicking again clears
 await page.getByRole('dialog').getByRole('button',{name:'Add paper',exact:true}).click();
 await expect(page.locator('.my-ratings')).toContainText('Memory');await expect(page.locator('.my-ratings')).toContainText('4/5');
 await expect(page.locator('.my-ratings')).not.toContainText('Compilers');
 await page.getByRole('button',{name:'Close dialog'}).click();await page.reload();
 await page.getByRole('textbox',{name:'Search library'}).fill('Rated memory paper');
 await expect(page.locator('.paper-card .tag-stars')).toHaveText(' ★4');
});
test('clicking a summary field opens a large editor; Esc closes only the editor',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Add paper',exact:true}).click();
 await page.getByLabel('Paper title').fill('Editor test');
 await page.getByRole('textbox',{name:'Methods',exact:true}).click();
 const big=page.getByRole('textbox',{name:'Methods (expanded)'});
 await expect(big).toBeFocused();
 await big.fill('First step\nSecond step');
 await page.keyboard.press('Escape');
 await expect(big).toHaveCount(0);
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.getByRole('textbox',{name:'Methods',exact:true})).toHaveValue('First step\nSecond step');
 await page.getByRole('button',{name:'Expand Key findings'}).click();
 await page.getByRole('textbox',{name:'Key findings (expanded)'}).fill('Big result');
 await page.getByRole('button',{name:'Done'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Add paper',exact:true}).click();
 await expect(page.locator('.points li')).toHaveText(['First step','Second step','Big result']);
});
test('reading goals suggest papers by abstract similarity and pick the next one',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 // The example goal: Ambit is already being read, so it comes next, with the reason.
 // Goals are tiles; clicking one expands its board.
 await expect(page.locator('.goal-board')).toHaveCount(0);
 await page.getByRole('button',{name:/^Connect ML systems & architecture:/}).click();
 const example=page.locator('.goal-item').filter({hasText:'Connect ML systems & architecture'});
 await expect(example.locator('.goal-next')).toContainText('Ambit');
 await expect(example.locator('.goal-next-why')).toContainText('Already in progress');
 // A new goal around FlashAttention.
 await page.getByRole('button',{name:'Set a goal'}).click();
 const form=page.getByRole('dialog',{name:'New reading goal'});
 await form.getByLabel('Goal name').fill('Memory-efficient attention');
 await form.getByRole('checkbox',{name:/FlashAttention/}).check();
 // The picker now ranks the other unread papers by similarity and shows the match.
 await expect(form.locator('.picker-row').nth(1).locator('.match-tag')).toContainText('match');
 await form.getByLabel('Filter papers').fill('in mem');
 await expect(form.locator('.picker-row').filter({hasText:'Ambit'})).toBeVisible();
 await form.getByLabel('Filter papers').fill('');
 await form.getByRole('button',{name:/Create goal|Save goal/}).click();
 const board=page.locator('.goal-item').filter({hasText:'Memory-efficient attention'});
 await expect(board.locator('.goal-next')).toContainText('FlashAttention');
 await expect(board.locator('.goal-next-why')).toHaveText('Next on this checklist'); // nothing to compare with yet
 // Suggestions to add, with a match % and the shared words.
 const ideas=board.locator('.goal-suggest li');
 await expect(ideas.first()).toContainText('% match');
 await page.screenshot({path:'test-results/goal-suggest.png'});
 const first=(await ideas.first().locator('strong').textContent()).trim();
 await ideas.first().getByRole('button',{name:/^Add .* to Memory-efficient attention$/}).click();
 await expect(board.locator('.goal-tiles')).toContainText(first);
 await expect(board.locator('.goal-suggest li').filter({hasText:first})).toHaveCount(0);
 expect(errors).toEqual([]);
});
test('reading goals show the first 10 as tiles; search finds the rest',async({page})=>{
 await page.goto('/');
 await page.evaluate(()=>localStorage.setItem('papertrail-library-v1',JSON.stringify({papers:[],goals:Array.from({length:12},(_,i)=>({id:`g${i}`,title:`Goal number ${i+1}`,month:`2026-${String(i+1).padStart(2,'0')}`,target:1,group:'',paperIds:[]}))})));
 await page.reload();await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 await expect(page.locator('.goal-summary')).toHaveCount(10);
 await expect(page.getByRole('status').filter({hasText:'Showing the first 10 of 12 goals'})).toBeVisible();
 await expect(page.locator('.goal-board')).toHaveCount(0);
 await page.getByLabel('Search goals').fill('number 1');
 await expect(page.locator('.goal-summary')).toHaveCount(4); // 1, 10, 11, 12
 const tile=page.getByRole('button',{name:/^Goal number 1:/});
 await expect(tile).toHaveAttribute('aria-expanded','false');
 await tile.click();
 await expect(tile).toHaveAttribute('aria-expanded','true');
 await expect(page.locator('.goal-board')).toHaveCount(1);
 await tile.click();
 await expect(page.locator('.goal-board')).toHaveCount(0);
});
test('more than 20 papers: library, goal checklist and goal picker show 20 at a time',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await page.evaluate(()=>{const papers=Array.from({length:25},(_,i)=>({id:`p${i}`,title:`Bulk paper ${i+1}`,authors:'A. Author',year:'2024',venue:'ISCA',status:'To read',groups:['Bulk'],takeaway:'',notes:'',ratings:{},abstract:'',methods:'',findings:'',limitations:'',nextSteps:'',addedAt:`2026-01-${String(i+1).padStart(2,'0')}`}));
  localStorage.setItem('papertrail-library-v1',JSON.stringify({papers,goals:[{id:'big',title:'Big goal',month:'2026-12',target:25,group:'',paperIds:papers.map(p=>p.id)}]}));});
 await page.reload();
 await expect(page.locator('.paper-card')).toHaveCount(20);
 const more=page.locator('.show-more');
 await expect(more).toContainText('Showing the first 20 of 25 papers');
 await more.getByRole('button',{name:'Show 5 more'}).click();
 await expect(page.locator('.paper-card')).toHaveCount(25);
 await expect(page.locator('.show-more')).toHaveCount(0);
 // A search narrows the list and starts again from the first page.
 await page.getByRole('textbox',{name:'Search library'}).fill('Bulk paper 1');
 await expect(page.locator('.paper-card')).toHaveCount(11);
 await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 await page.getByRole('button',{name:/^Big goal:/}).click();
 const board=page.locator('.goal-item').filter({hasText:'Big goal'});
 await expect(board.locator('.goal-tile')).toHaveCount(20);
 await board.getByRole('button',{name:'Show 5 more'}).click();
 await expect(board.locator('.goal-tile')).toHaveCount(25);
 await page.getByRole('button',{name:'Set a goal'}).click();
 const form=page.getByRole('dialog',{name:'New reading goal'});
 await expect(form.locator('.picker-row')).toHaveCount(20);
 await expect(form.locator('.show-more')).toContainText('of 25 other papers');
 await form.getByRole('button',{name:'Close dialog'}).click();
 // Editing a goal that already has 25 papers: they all show, and unpicked ones page in below.
 await page.evaluate(()=>{const d=JSON.parse(localStorage.getItem('papertrail-library-v1'));for(let i=0;i<25;i++)d.papers.push({...d.papers[0],id:`q${i}`,title:`Extra paper ${i+1}`});localStorage.setItem('papertrail-library-v1',JSON.stringify(d));});
 await page.reload();await page.getByRole('button',{name:'Reading goals',exact:true}).click();
 await page.getByRole('button',{name:/^Big goal:/}).click();
 await page.locator('.goal-item').filter({hasText:'Big goal'}).getByRole('button',{name:'Edit papers'}).click();
 const edit=page.getByRole('dialog',{name:'Edit goal'});
 await expect(edit.locator('.picker-row')).toHaveCount(45);
 await edit.getByRole('button',{name:'Show 5 more'}).click();
 await expect(edit.locator('.picker-row')).toHaveCount(50);
 expect(errors).toEqual([]);
});
