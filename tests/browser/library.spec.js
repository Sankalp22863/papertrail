import {test,expect} from '@playwright/test';
test('paper, annotation, grouping, goal and deletion persist correctly',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.paper-card')).toHaveCount(6);
  await page.getByRole('button',{name:'Add paper',exact:true}).click();
  await page.getByLabel('Paper title').fill('Memory bandwidth for efficient accelerators');
  await page.getByLabel('Authors',{exact:true}).fill('Test Researcher');
  await page.getByLabel('Reading notes',{exact:true}).fill('Memory hierarchy and data movement dominate accelerator energy. Compiler schedules improve data reuse.');
  await page.getByRole('button',{name:/\+ Memory systems/}).click();
  await page.getByRole('button',{name:'Use opening notes'}).click();
  await page.getByLabel('Annotated PDF',{exact:true}).setInputFiles({name:'annotated.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF')});
  await page.getByRole('dialog').getByRole('button',{name:'Add paper',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Memory bandwidth for efficient accelerators'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Open annotated PDF'})).toBeVisible();
  const popupPromise=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Open annotated PDF'}).click();
  const popup=await popupPromise;await popup.close();
  const status=page.getByRole('combobox',{name:'Reading status'});
  await expect(status).toHaveValue('To read');
  await status.selectOption('Reading');
  await expect(status).toHaveValue('Reading');
  await status.selectOption('Read');
  await expect(status).toHaveValue('Read');
  await page.screenshot({path:'test-results/status-dropdown.png'});
  await page.getByRole('button',{name:'Close dialog'}).click();
  await page.reload();
  await page.getByRole('textbox',{name:'Search library'}).fill('Memory bandwidth for efficient accelerators');
  await expect(page.locator('.paper-card')).toHaveCount(1);
  await expect(page.locator('.paper-card')).toContainText('Read');
  await page.getByRole('button',{name:'Reading goals',exact:true}).click();
  await page.getByRole('button',{name:'Set a goal'}).click();
  await page.getByLabel('Goal name').fill('Study memory systems');
  await page.getByRole('button',{name:'Create goal'}).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('at least one paper');
  await page.getByRole('checkbox',{name:/FlashAttention/}).check();
  await expect(page.getByLabel('Papers to finish')).toHaveValue('1');
  await expect(page.getByLabel('Papers to finish')).toHaveAttribute('readonly','');
  await page.getByLabel('Focus topic').fill('Memory systems');
  await page.getByRole('button',{name:'Create goal'}).click();
  const goal=page.locator('.goal-item').filter({hasText:'Study memory systems'});
  await expect(goal).toContainText('0% complete');
  await expect(goal.locator('.goal-next')).toContainText('FlashAttention');
  await page.getByRole('button',{name:/^Library/}).click();
  await page.locator('.paper-card').click();
  await page.getByRole('button',{name:'Delete paper',exact:true}).click();
  await page.getByRole('button',{name:'Delete paper',exact:true}).click();
  await expect(page.getByText('No papers match these filters')).toBeVisible();
  await page.reload();
  await expect(page.locator('.paper-card')).toHaveCount(6);
  expect(errors).toEqual([]);
});
test('invalid PDF is rejected without creating a paper',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Add paper',exact:true}).click();await page.getByLabel('Paper title').fill('Invalid upload');await page.getByLabel('Annotated PDF',{exact:true}).setInputFiles({name:'wrong.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a pdf')});await page.getByRole('dialog').getByRole('button',{name:'Add paper',exact:true}).click();await expect(page.getByRole('alert')).toContainText('valid PDF');await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('.paper-card')).toHaveCount(6);
});
test('mobile navigation, empty filters, and local account messaging',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.locator('.paper-card')).toHaveCount(6);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.getByRole('textbox',{name:'Search library'}).fill('no matches anywhere');await expect(page.getByText('No papers match these filters')).toBeVisible();await page.getByRole('button',{name:'Reset filters'}).click();await expect(page.locator('.paper-card')).toHaveCount(6);await page.getByRole('button',{name:'Log in',exact:true}).click();await expect(page.getByText('Login and signup require a connected Supabase project.')).toBeVisible();await page.getByRole('button',{name:'Continue locally'}).click();await page.getByRole('button',{name:'Toggle navigation'}).click();await page.getByRole('button',{name:'Settings & imports'}).click();await expect(page.getByRole('heading',{name:'Notability imports'})).toBeVisible();
});
test('discovery: OpenAlex results ranked by abstract similarity, citations, references, and fallbacks',async({page})=>{
 const W=(id,title,abstract,extra={})=>({id:`https://openalex.org/${id}`,display_name:title,publication_year:2024,cited_by_count:extra.cites||0,doi:extra.doi||`https://doi.org/10.9999/${id}`,authorships:[{author:{display_name:'A. Researcher'}}],primary_location:{source:{display_name:'Test venue'}},abstract_inverted_index:Object.fromEntries(abstract.split(' ').map((w,i)=>[w,[i]]))});
 const asked=[];let openalexDown=false,crossrefDown=false;
 await page.route('https://api.openalex.org/**',route=>{const url=decodeURIComponent(route.request().url());asked.push(url);
  if(openalexDown)return route.fulfill({status:503,body:'down'});
  if(url.includes('/works/doi:'))return route.fulfill({json:W('W1','Attention Is All You Need','The Transformer relies on attention')});
  if(url.includes('filter=cites:W1'))return route.fulfill({json:{meta:{count:1234},results:[W('W7','A paper citing transformers','Building on attention we scale transformer models',{cites:50})]}});
  if(url.includes('filter=cited_by:W1'))return route.fulfill({json:{meta:{count:2},results:[W('W8','Neural machine translation by jointly learning to align','Attention for alignment in translation')]}});
  return route.fulfill({json:{results:[
   W('W2','Compiler-aware memory planning','Compilers plan memory buffers for tensor programs',{cites:900}),
   W('W3','Linear attention transformers','Attention in transformers with linear cost for long sequences of tokens',{cites:3}),
   W('W4','FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness','IO aware attention',{doi:'https://doi.org/10.48550/arxiv.2205.14135'}),
  ]}});});
 await page.route('https://api.crossref.org/**',route=>crossrefDown?route.fulfill({status:503,body:'Unavailable'}):route.fulfill({json:{message:{items:[{DOI:'10.1234/example',title:['Crossref fallback result'],author:[{given:'A',family:'Researcher'}],published:{'date-parts':[[2024]]},'container-title':['Test venue']}]}}}));
 await page.goto('/');await page.getByRole('button',{name:'Discover',exact:true}).click();
 // Connections in the library use abstract similarity too.
 await expect(page.locator('.settings-card').filter({hasText:'Connections in your library'})).toContainText('% match');
 await page.getByRole('button',{name:'Find published papers'}).click();
 // Ranked by similarity (not citations); papers already in the library are hidden.
 await expect(page.locator('.result-card').first().locator('h3')).toHaveText('Linear attention transformers');
 await expect(page.locator('.result-card').first()).toContainText('% match');
 await expect(page.getByText('1 already in your library is hidden.')).toBeVisible();
 await expect(page.getByRole('heading',{name:/FlashAttention/})).toHaveCount(0);
 expect(asked[0]).toMatch(/search=Attention Is All You Need/);
 await page.screenshot({path:'test-results/discover-openalex.png'});
 // Cited by and References.
 await page.getByRole('tab',{name:/Cited by/}).click();
 await expect(page.getByRole('heading',{name:'A paper citing transformers'})).toBeVisible();
 await expect(page.getByText(/1,234 papers cite this one/)).toBeVisible();
 await page.getByRole('tab',{name:/References/}).click();
 await expect(page.getByRole('heading',{name:'Neural machine translation by jointly learning to align'})).toBeVisible();
 // Adding a result pre-fills the form, abstract included.
 await page.getByRole('tab',{name:/Related/}).click();
 await page.locator('.result-card').first().getByRole('button',{name:'Add to reading list'}).click();
 await expect(page.getByLabel('Paper title')).toHaveValue('Linear attention transformers');
 await expect(page.getByRole('textbox',{name:/^Abstract/})).toHaveValue(/linear cost/);
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 // OpenAlex down → Crossref; both down → a clear error.
 openalexDown=true;
 await page.getByRole('button',{name:'Find published papers'}).click();
 await expect(page.getByRole('heading',{name:'Crossref fallback result'})).toBeVisible();
 await expect(page.getByText(/From Crossref/)).toBeVisible();
 crossrefDown=true;
 await page.getByRole('button',{name:'Find published papers'}).click();
 await expect(page.getByRole('alert')).toContainText('Paper search is unavailable');
});
test('Discover: pick the starting paper by partial search',async({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'Discover',exact:true}).click();
 const box=page.getByRole('combobox',{name:'Start from'});
 await expect(box).toHaveValue('Attention Is All You Need');
 await box.click();
 await box.fill('low rank');
 const list=page.getByRole('listbox',{name:'Start from results'});
 await expect(list.getByRole('option')).toHaveCount(1);
 await expect(list.getByRole('option')).toContainText('LoRA');
 await page.screenshot({path:'test-results/discover-search.png'});
 await box.press('Enter');
 await expect(box).toHaveValue('LoRA: Low-Rank Adaptation of Large Language Models');
 await expect(page.getByRole('listbox')).toHaveCount(0);
 // Arrow keys move through matches; the empty choice means "your research interests".
 await box.click();
 await box.fill('mem acc');
 await expect(page.getByRole('option')).toHaveCount(1);
 await box.press('Escape');
 await expect(box).toHaveValue('LoRA: Low-Rank Adaptation of Large Language Models');
 await box.click();
 await page.getByRole('option',{name:'Your research interests'}).click();
 await expect(box).toHaveValue('Your research interests');
});
test('keyword tags are suggested from the paper and added with a click',async({page})=>{
 await page.goto('/');
 await page.getByRole('button',{name:'Add paper',exact:true}).click();
 await page.getByLabel('Paper title').fill('Systolic Arrays for Sparse Attention');
 await page.getByRole('textbox',{name:/^Abstract/}).fill('We map sparse attention onto systolic arrays. Systolic arrays reuse operands and sparse attention skips zero blocks.\nIndex Terms—Systolic arrays, sparsity, hardware accelerators.');
 const box=page.locator('.keyword-tags');
 await expect(box.getByRole('button',{name:'Add tag Systolic arrays'})).toContainText('author keyword');
 await expect(box.getByRole('button',{name:'Add tag Sparsity'})).toBeVisible();
 await expect(box.getByRole('button',{name:/Add tag Sparse attention/i})).toContainText('from the text');
 await page.screenshot({path:'test-results/keyword-tags.png'});
 await box.getByRole('button',{name:'Add tag Systolic arrays'}).click();
 await expect(page.getByLabel(/Topic groups/)).toHaveValue(/Systolic arrays/);
 await expect(box.getByRole('button',{name:'Add tag Systolic arrays'})).toHaveCount(0); // already added
});
test('the top bar switches between dark and light mode, and remembers it',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});
  await page.goto('/');
  const root=page.locator('html');
  await expect(root).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Switch to light mode'}).click();
  await expect(root).toHaveAttribute('data-theme','light');
  expect(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme','light');
  await page.screenshot({path:'test-results/light-mode.png'});
  await page.getByRole('button',{name:'Switch to dark mode'}).click();
  await expect(root).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:'test-results/dark-mode.png'});
});
test('the mind map shows topics as linked circles; clicking one opens it in the library',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button',{name:'Mind map',exact:true}).click();
  const map=page.getByRole('img',{name:'Mind map of your topics'});
  await expect(map.locator('.mm-node.topic')).toHaveCount(7);
  await expect(map.locator('.mm-link.topic').first()).toBeAttached();
  const memory=page.getByRole('button',{name:/^Memory systems: 3 papers, 1 read/});
  const before=await memory.getAttribute('transform');
  await page.waitForTimeout(700);
  expect(await memory.getAttribute('transform')).not.toBe(before); // it jiggles
  await memory.hover({force:true}); // it never sits still, so skip waiting for it to
  await expect(page.locator('.mindmap-card')).toContainText('Linked to');
  await page.screenshot({path:'test-results/mindmap-dark.png'});
  await page.getByLabel('Show papers').check();
  await expect(map.locator('.mm-node.paper')).toHaveCount(6);
  await page.getByRole('button',{name:'Shake it'}).click();
  await page.getByRole('button',{name:'Hold still'}).click();
  await page.getByRole('button',{name:'Switch to light mode'}).click();
  await page.waitForTimeout(600);
  await page.screenshot({path:'test-results/mindmap-light.png'});
  await page.getByLabel('Show papers').uncheck();
  await page.getByRole('button',{name:/^Compilers: 1 paper/}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Filter topics')).toHaveValue('Compilers');
  await expect(page.locator('.paper-card')).toHaveCount(1);
  expect(errors).toEqual([]);
});
