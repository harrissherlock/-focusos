import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const chrome=process.env.CHROME_BIN ||
  ['google-chrome','google-chrome-stable','chromium','chromium-browser']
    .find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
if(!chrome)throw Error('找不到 Chromium 或 Google Chrome。');

function port(){
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>resolve(p));});
  });
}
async function until(callback,message,timeout=15000){
  const expires=Date.now()+timeout;
  while(Date.now()<expires){
    try {const value=await callback();if(value)return value;}catch{}
    await new Promise(resolve=>setTimeout(resolve,130));
  }
  throw Error(message);
}
const serverPort=await port();
const profile=await mkdtemp(join(tmpdir(),'focusos-dashboard-'));
const app=spawn(process.execPath,['scripts.mjs','serve','--port',String(serverPort)],{cwd:root,stdio:'ignore'});
let chromeProcess,ws;
try {
  const url='http://127.0.0.1:'+serverPort+'/';
  await until(async()=>{const r=await fetch(url);return r.ok;},'FocusOS 服务启动失败。');
  chromeProcess=spawn(chrome,['--headless=new','--no-sandbox','--disable-gpu',
    '--disable-dev-shm-usage','--remote-allow-origins=*','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  const debug=await until(async()=>{
    const contents=await readFile(join(profile,'DevToolsActivePort'),'utf8');
    return Number(contents.split('\n')[0]);
  },'浏览器调试端口不可用。');
  const target=await until(async()=>{
    const data=await (await fetch('http://127.0.0.1:'+debug+'/json')).json();
    return data.find(row=>row.type==='page')?.webSocketDebuggerUrl;
  },'未找到浏览器页面。');
  ws=new WebSocket(target);
  await new Promise((resolve,reject)=>{
    ws.addEventListener('open',resolve,{once:true});
    ws.addEventListener('error',reject,{once:true});
  });
  const pending=new Map();let serial=0;
  ws.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(!message.id||!pending.has(message.id))return;
    const {resolve,reject}=pending.get(message.id);pending.delete(message.id);
    if(message.error)reject(Error(message.error.message));else resolve(message.result);
  });
  function send(method,params={}){
    const id=++serial;
    return new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject});
      ws.send(JSON.stringify({id,method,params}));
    });
  }
  async function evaluate(expression){
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async function clickAt(selector){
    const bounds=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return null;el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight,hit:document.elementFromPoint(x,y)?.closest(${JSON.stringify(selector)})===el};})()`);
    assert.ok(bounds?.visible,`控件没有出现在可视区域：${selector}`);
    assert.ok(bounds.hit,`控件被其他页面元素遮挡：${selector}`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:bounds.x,y:bounds.y});
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x:bounds.x,y:bounds.y,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:bounds.x,y:bounds.y,button:'left',clickCount:1});
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"dashboard-config\"]')"),'首页未正常打开。');
  const capture=async name=>{
    if(process.env.CAPTURE_DASHBOARD!=='1')return;
    const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
    await mkdir(join(root,'tests','artifacts'),{recursive:true});
    await writeFile(join(root,'tests','artifacts',name+'.png'),Buffer.from(image.data,'base64'));
  };
  assert.equal(await evaluate("document.querySelectorAll('.summary-card').length"),0);
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  assert.equal(await evaluate("!!document.querySelector('.wb-welcome-panel')"),true);
  assert.equal(await evaluate("document.querySelectorAll('.wb-welcome-panel').length"),1);
  assert.ok(await evaluate("(()=>{const grid=document.querySelector('.wb-smart-grid').getBoundingClientRect(),card=document.querySelector('.wb-welcome-panel').getBoundingClientRect();return card.width>=Math.min(600,grid.width*.7)&&card.right<=grid.right+2&&card.left>=grid.left-2})()"),'空白总览的欢迎卡片宽度不足或超出网格。');
  assert.ok(await evaluate("document.querySelector('.wb-welcome-copy h3').getBoundingClientRect().height<90"),'欢迎卡片标题发生异常纵向换行。');
  assert.equal(await evaluate("!!document.querySelector('.wb-overview-strip')"),false);
  assert.ok(await evaluate("document.querySelector('.wb-smart-grid').getBoundingClientRect().top-document.querySelector('.wb-overview-heading').getBoundingClientRect().bottom<90"),'工作台顶部存在过大的空白。');
  await capture('dashboard-empty-desktop');

  // The editor remains separate from the overview and retains the original controls.
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),false);
  await clickAt('.wb-settings-trigger');
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),true);
  assert.equal(await evaluate("document.querySelectorAll('.wb-config-item').length"),10);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.wb-dashboard-overlay')).position"),'fixed');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.wb-dashboard-editor')).color"),'rgb(85, 71, 67)');
  assert.equal(await evaluate("document.querySelector('.wb-dashboard-editor').tagName"),'SECTION');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  await capture('dashboard-settings-drawer');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),false);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");

  await clickAt('.wb-config-item[data-dashboard-drag="today"] [data-action="dashboard-toggle"]');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.pinned.includes('today')"),true);
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"today\"]')"),true);
  assert.equal(await evaluate("!!document.querySelector('.wb-welcome-panel')"),false);
  await clickAt('.wb-config-item[data-dashboard-drag="today"] [data-action="dashboard-toggle"]');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.hidden.includes('today')"),true);
  assert.equal(await evaluate("document.querySelector('.wb-config-item[data-dashboard-drag=\"today\"] button[data-action=\"dashboard-toggle\"]').textContent.trim()"),'显示');
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"today\"]')"),false);

  const moved=await evaluate("document.querySelectorAll('.wb-config-item')[1].dataset.dashboardDrag");
  await evaluate("document.querySelector('.wb-config-item[data-dashboard-drag=\"'+document.querySelectorAll('.wb-config-item')[1].dataset.dashboardDrag+'\"] button[data-action=\"dashboard-move\"][data-id$=\"|-1\"]').click()");
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),moved);
  await evaluate("(()=>{const e=document.querySelector('[data-dashboard-width=\"projects\"]');e.value='8';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.widths.projects"),8);
  await evaluate("(()=>{const e=document.querySelector('[data-dashboard-height=\"projects\"]');e.value='320';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.heights.projects"),320);
  await evaluate("const input=document.querySelector('#dashboard-limit');input.value='7';input.dispatchEvent(new Event('change',{bubbles:true}));");
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'7');

  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),false);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"dashboard-config\"]')"),'刷新后未正常加载首页。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  assert.equal(await evaluate("!!document.querySelector('.wb-welcome-panel')"),true);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-config-item').length"),10);
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.widths.projects"),8);
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.heights.projects"),320);
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'7');
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),moved);
  await evaluate("document.querySelector('[data-action=\"dashboard-reset\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  assert.equal(await evaluate("Object.keys(JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.widths).length"),0);
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'5');
  const dragged=await evaluate("document.querySelectorAll('.wb-config-item')[3].dataset.dashboardDrag");
  await evaluate("const rows=[...document.querySelectorAll('.wb-config-item')];const transfer=new DataTransfer();rows[3].dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));const bounds=rows[0].getBoundingClientRect();rows[0].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:bounds.top+2}));rows[0].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:bounds.top+2}));");
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),dragged);
  assert.equal(await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"import-center\"]')===null"),true);
  assert.equal(await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"obsidian\"]')!==null"),true);
  await evaluate("document.querySelector('#dashboard-show-empty').click()");
  assert.equal(await evaluate("document.querySelector('#dashboard-show-empty').checked"),true);
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),9);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),9);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"dashboard-config\"]')"),'显示空模块的设置未保存。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),9);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  await evaluate("document.querySelector('#dashboard-show-empty').click()");
  await evaluate("document.querySelector('[data-action=\"dashboard-reset\"]').click()");
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  assert.equal(await evaluate("!!document.querySelector('.wb-welcome-panel')"),true);
  await evaluate("document.querySelector('.wb-welcome-actions [data-action=\"new\"][data-id=\"day\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"title\"]')"),'新建每日任务窗口未打开。');
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='整理论文实验数据';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.wb-task-row')?.textContent.includes('整理论文实验数据')"),'新建任务未出现在工作台首页。');
  assert.equal(await evaluate("!!document.querySelector('.wb-welcome-panel')"),false);
  assert.equal(await evaluate("!!document.querySelector('.wb-overview-strip')"),true);
  assert.ok(await evaluate("document.querySelector('.wb-smart-grid').getBoundingClientRect().top-document.querySelector('.wb-overview-strip').getBoundingClientRect().bottom<90"),'工作台概况和任务之间存在过大的空白。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),1);
  assert.ok(await evaluate("document.querySelector('.wb-widget-shell').getBoundingClientRect().width > document.querySelector('.wb-smart-grid').getBoundingClientRect().width * .45"),'模块宽度明显小于设置值。');
  assert.equal(await evaluate("document.querySelector('.wb-task-category')?.textContent.includes('未分类')"),true);
  await new Promise(resolve=>setTimeout(resolve,1700));
  await capture('dashboard-with-tasks-desktop');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until(()=>evaluate("document.documentElement.clientWidth<=390"),'移动端视口未应用。');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.wb-smart-grid')).gridTemplateColumns.split(' ').length"),6);
  assert.ok(await evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")<=3,'移动端首页出现水平溢出。');
  await capture('dashboard-with-tasks-mobile');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate("if(document.querySelector('#editor').open)document.querySelector('#editor').close()");
  await until(()=>evaluate("!document.querySelector('#editor').open"),'任务编辑窗口未关闭。');
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"project\\\"]').click()");
  await until(()=>evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"project\\\"]').classList.contains('active')"),'项目导航未切换。');
  await evaluate("document.querySelector('[data-action=\\\"new\\\"][data-id=\\\"project\\\"]').click()");
  await until(()=>evaluate("document.querySelector('#editor')?.open&&document.querySelector('#editor-title')?.textContent==='新建项目'"),'项目编辑窗口未打开。'+String(await evaluate("document.querySelector('#editor-title')?.textContent+' | '+document.querySelector('#form-error')?.textContent+' | '+document.querySelector('#editor')?.open+' | '+document.querySelector('#toast')?.textContent")));
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='科研项目';(()=>{let control=document.querySelector('#edit-form [name=\\\"projectStorageMode\\\"]');if(!control){control=document.createElement('input');control.type='hidden';control.name='projectStorageMode';document.querySelector('#edit-form').append(control);}control.value='record';})();document.querySelector('#edit-form').requestSubmit()");
  const projectId=await until(async()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.kind==='project'&&x.title==='科研项目')?.id"),'项目未保存。');
  const dailyId=await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.kind==='day')?.id");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  await until(()=>evaluate("document.querySelectorAll('.wb-widget-shell').length===2"),'工作台没有展示每日任务与项目进度。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-smart-grid>.wb-widget-shell').length"),2);
  assert.ok(await evaluate("(()=>{const grid=document.querySelector('.wb-smart-grid').getBoundingClientRect();const blocks=[...document.querySelectorAll('.wb-smart-grid>.wb-widget-shell')].map(el=>el.getBoundingClientRect());return blocks.every(r=>r.width>=grid.width*.4&&r.right<=grid.right+2&&r.left>=grid.left-2)})()"),'项目卡片宽度与容器不匹配。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-compact-empty').length"),0);
  await capture('dashboard-with-tasks-and-projects');

  // Place and resize modules directly on the dashboard while its settings panel is open.
  await clickAt('.wb-settings-trigger');
  assert.equal(await evaluate("document.querySelector('.wb-dashboard-editor')!==null"),true);
  assert.ok(await evaluate("(()=>{const r=document.querySelector('.wb-widget-grip[data-dashboard-drag=\"projects\"]').getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('[data-dashboard-drag]')?.dataset.dashboardDrag==='projects'})()"),'工作台模块的拖动手柄被遮挡。');
  await evaluate("(()=>{const source=document.querySelector('.wb-widget-grip[data-dashboard-drag=\"projects\"]');const target=document.querySelector('[data-dashboard-widget=\"today\"]');const transfer=new DataTransfer();source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));const rect=target.getBoundingClientRect();target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:rect.top+2}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:rect.top+2}));})()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.order.indexOf('projects')<JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.order.indexOf('today')"),true);
  assert.equal(await evaluate("document.querySelector('.wb-smart-grid>.wb-widget-shell').dataset.dashboardWidget"),'projects');
  await evaluate("(()=>{const e=document.querySelector('[data-dashboard-width=\"today\"]');e.value='6';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
  const widthBefore=await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().width");
  const heightBefore=await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().height");
  const handle=await evaluate("(()=>{const r=document.querySelector('[data-dashboard-resize=\"today\"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x,y:handle.y});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:handle.x,y:handle.y,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x+135,y:handle.y+90,button:'left',buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:handle.x+135,y:handle.y+90,button:'left',clickCount:1});
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.widths.today>6&&JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.heights.today>=180"),'拖动模块右下角未保存新尺寸。');
  const widthAfter=await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().width");
  assert.ok(widthAfter>widthBefore+25,'调整宽度后没有改变实际卡片宽度。');
  const heightAfter=await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().height");
  assert.ok(heightAfter>heightBefore+40,'调整高度后没有改变实际卡片高度。');
  await capture('dashboard-layout-customized');
  await evaluate("document.querySelector('.wb-editor-header [data-action=\"dashboard-config\"]').click()");
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&document.querySelectorAll('.wb-smart-grid>.wb-widget-shell').length===2"),'布局调整后刷新没有保留模块。');
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().width>document.querySelector('.wb-smart-grid').getBoundingClientRect().width*.5"),'模块宽度刷新后未保留。');
  assert.equal(await evaluate("document.querySelector('.wb-smart-grid>.wb-widget-shell').dataset.dashboardWidget"),'projects');
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"today\"]').getBoundingClientRect().height>=JSON.parse(localStorage.getItem('focusos.v2')).settings.dashboard.heights.today"),'模块高度刷新后未保留。');



  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"inbox\\\"]').click()");
  await evaluate("document.querySelector('[data-action=\\\"capture\\\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form select[name=\\\"entityId\\\"]')"),'收集箱关联选择不可用。');
  assert.equal(await evaluate("document.querySelectorAll('#edit-form select[name=\\\"entityId\\\"] optgroup').length"),4);
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='尝试新的实验';document.querySelector('#edit-form textarea[name=\\\"notes\\\"]').value='需要进一步整理';document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value="+JSON.stringify(projectId)+";document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.inbox-link')?.textContent.includes('科研项目')"),'收集箱未显示项目关联。');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"inbox\"]')"),true);
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"inbox\"]').textContent.includes('尝试新的实验')"));
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"inbox\"] [data-action=\"inbox-convert\"]')!==null"));
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"inbox\"] [data-action=\"capture\"]')!==null"));
  await evaluate("document.querySelector('[data-dashboard-widget=\"inbox\"] [data-action=\"capture-edit\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'编辑收集记录');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value"),'尝试新的实验');
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  assert.ok(await evaluate("document.querySelector('[data-dashboard-widget=\"inbox\"] [data-action=\"nav\"][data-id=\"inbox\"]')!==null"));
  await capture('dashboard-with-inbox');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"inbox\"]').click()");
  const inboxId=await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inbox[0]?.id");
  await evaluate("document.querySelector('[data-action=\\\"capture-edit\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value"),projectId);
  await evaluate("document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value="+JSON.stringify(dailyId)+";document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.inbox-link')?.textContent.includes('每日任务')"),'编辑关联后未更新显示。');
  await evaluate("document.querySelector('[data-action=\\\"capture-edit\\\"]').click()");
  await evaluate("document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value="+JSON.stringify(projectId)+";document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.inbox-link')?.textContent.includes('科研项目')"),'修改关联后未返回项目。');
  await evaluate("document.querySelector('[data-action=\\\"inbox-convert\\\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form select[name=\\\"kind\\\"]')"),'转换类型窗口未打开。');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\\\"inboxId\\\"]')"),'未进入每日任务编辑。');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value"),'尝试新的实验');
  assert.equal(await evaluate("document.querySelector('#edit-form select[name=\\\"projectId\\\"]').value"),projectId);
  assert.equal(await evaluate("document.querySelectorAll('#edit-form [data-category-picker]').length"),1);
  assert.equal(await evaluate("document.querySelectorAll('#edit-form .category-custom-field:not([hidden])').length"),0);
  await evaluate("(()=>{const picker=document.querySelector('#edit-form [data-category-picker]');picker.value='__custom__';picker.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.equal(await evaluate("document.querySelectorAll('#edit-form .category-custom-field:not([hidden])').length"),1);
  await evaluate("(()=>{const picker=document.querySelector('#edit-form [data-category-picker]');picker.value='科研';picker.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.equal(await evaluate("document.querySelectorAll('#edit-form .category-custom-field:not([hidden])').length"),0);
  assert.equal(await evaluate("Array.from(document.querySelector('#edit-form [data-category-picker]').options).some(opt=>opt.value==='科研')"),true);
  await evaluate("(()=>{const select=document.querySelector('#edit-form [data-category-picker]');select.value='科研';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=' + JSON.stringify('category') + ']').value"),'科研');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inbox.length===0"),'收集记录转换后仍在收集箱。');
  // Converting an inbox entry must offer a real category selector and persist the selected category.
  const convertedInboxTask=await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='尝试新的实验')");
  assert.equal(convertedInboxTask.category,'科研');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"inbox\"]')"),false);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"inbox\"]').click()");
  const converted=await evaluate("(()=>{const s=JSON.parse(localStorage.getItem('focusos.v2'));return s.entities.find(e=>e.title==='尝试新的实验');})()");
  assert.equal(converted.projectId,projectId);
  assert.equal(converted.sourceEntityId,projectId);
  assert.equal(converted.kind,'day');
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.title==='尝试新的实验')"),'转换后关联未保留。');
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"inspiration\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"科研\\\"]')!==null"),true);
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"生活\\\"]')!==null"),true);
  await evaluate("document.querySelector('[data-action=\\\"idea-new\\\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\\\"category\\\"]')"),'灵感分类输入不可用。');
  assert.ok(await evaluate("document.querySelectorAll('#edit-form [data-category-picker] option').length")>=5);
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='新实验灵感';document.querySelector('#edit-form textarea[name=\\\"body\\\"]').value='实验构想';document.querySelector('#edit-form input[name=\\\"category\\\"]').value='科研';document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value="+JSON.stringify(projectId)+";document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.idea-card')?.textContent.includes('新实验灵感')"),'科研灵感未显示。');
  assert.equal(await evaluate("document.querySelector('.idea-card .idea-category-label').textContent"),'科研');
  await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"生活\\\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.idea-card').length"),0);
  await evaluate("document.querySelector('[data-action=\\\"idea-new\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\\\"category\\\"]').value"),'生活');
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='居家整理';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.idea-card')?.textContent.includes('居家整理')"),'生活灵感未显示。');
  assert.equal(await evaluate("document.querySelectorAll('.idea-card').length"),1);
  await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"科研\\\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.idea-card').length"),1);
  assert.equal(await evaluate("document.querySelector('.idea-card h3').textContent"),'新实验灵感');
  await evaluate("document.querySelector('.idea-card [data-action=\\\"idea-edit\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\\\"category\\\"]').value"),'科研');
  assert.equal(await evaluate("document.querySelector('#edit-form select[name=\\\"entityId\\\"]').value"),projectId);
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='已整理的新实验';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.idea-card')?.textContent.includes('已整理的新实验')"),'编辑后灵感未显示。');
  await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"全部\\\"]').click()");
  await evaluate("document.querySelector('[data-action=\\\"idea-new\\\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='徒步路线';document.querySelector('#edit-form input[name=\\\"category\\\"]').value='旅行';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"旅行\\\"]')"),'自定义分类未生成。');
  await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"旅行\\\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.idea-card').length"),1);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"inspiration\\\"]')"),'刷新后页面未加载。');
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"inspiration\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"旅行\\\"]')!==null"),true);
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"idea-filter\\\"][data-id=\\\"科研\\\"] span').textContent.trim()"),'1');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inspirations.find(x=>x.title==='已整理的新实验')?.entityId"),projectId);
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"month\\\"]').click()");
  await evaluate("document.querySelector('[data-action=\\\"new\\\"][data-id=\\\"month\\\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\\\"title\\\"]')"),'月度任务窗口未打开。');
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='数据标注';document.querySelector('#edit-form').requestSubmit()");
  const annotationId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.title==='数据标注')?.id"),'数据标注任务未保存。');
  await evaluate(`document.querySelector('[data-action="detail"][data-id="${annotationId}"]').click()`);
  await until(()=>evaluate("!!document.querySelector('[data-action=\\\"task-step-add\\\"]')"),'任务环节管理不可用。');
  await evaluate("document.querySelector('[data-action=\\\"task-step-add\\\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='数据标注调研';document.querySelector('#edit-form').requestSubmit()");
  const researchStep=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注')?.steps?.find(s=>s.title==='数据标注调研')?.id"),'数据标注调研环节未保存。');
  assert.equal(await evaluate("document.querySelectorAll('.task-phase-row').length"),1);
  await evaluate(`document.querySelector('[data-action="task-step-child"][data-id="${annotationId}|${researchStep}"]').click()`);
  assert.equal(await evaluate("document.querySelector('#edit-form select[name=\"parentId\"]').value"),researchStep);
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='标注软件比较';document.querySelector('#edit-form').requestSubmit()");
  const comparisonStep=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注')?.steps?.find(s=>s.title==='标注软件比较')?.id"),'二级任务环节未保存。');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注').steps.find(s=>s.id==="${comparisonStep}").parentId`),researchStep);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"inbox\"]').click()");
  await evaluate("document.querySelector('[data-action=\"capture\"]').click()");
  await evaluate(`document.querySelector('#edit-form input[name="title"]').value='标注调研资料';{ const selector=document.querySelector('#edit-form select[name="entityId"]');selector.value="${annotationId}";selector.dispatchEvent(new Event('change',{bubbles:true})); }`);
  await until(()=>evaluate("!!document.querySelector('#association-explorer [data-action=\"association-select\"]')"),'收集箱任务树未展示。');
  await evaluate(`document.querySelector('#association-explorer [data-action="association-select"][data-id="${comparisonStep}"]').click()`);
  await evaluate("document.querySelector('#association-explorer input[name=\"newStep\"]').value='标注比较总结';document.querySelector('#association-explorer [data-action=\"association-add\"]').click()");
  const selectedPhase=await evaluate("document.querySelector('#edit-form input[name=\"stepId\"]').value");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注').steps.length"),2);
  assert.ok(selectedPhase);
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.inbox-link')?.textContent.includes('标注比较总结')"),'收集箱未展示完整环节目录。');
  const selectedRow=await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inbox.find(x=>x.title==='标注调研资料')");
  assert.equal(selectedRow.stepId,selectedPhase);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注').steps.find(s=>s.id==="${selectedPhase}").parentId`),comparisonStep);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"inspiration\"]').click()");
  await evaluate("document.querySelector('[data-action=\"idea-new\"]').click()");
  await evaluate(`document.querySelector('#edit-form input[name="title"]').value='半自动数据标注构想';document.querySelector('#edit-form input[name="category"]').value='科研';{ const selector=document.querySelector('#edit-form select[name="entityId"]');selector.value="${annotationId}";selector.dispatchEvent(new Event('change',{bubbles:true})); }`);
  await evaluate(`document.querySelector('#association-explorer [data-action="association-select"][data-id="${researchStep}"]').click()`);
  await evaluate("document.querySelector('#association-explorer input[name=\"newStep\"]').value='数据标注软件制作';document.querySelector('#association-explorer [data-action=\"association-add\"]').click()");
  const softwareStep=await evaluate("document.querySelector('#edit-form input[name=\"stepId\"]').value");
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注')?.steps?.some(s=>s.title==='数据标注软件制作')"),'灵感创建环节未保存。');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inspirations.find(x=>x.title==='半自动数据标注构想')?.stepId"),softwareStep);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='数据标注').steps.find(s=>s.id==="${softwareStep}").parentId`),researchStep);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.title==='数据标注')"),'任务环节未持久保存。');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.title==='数据标注').steps.length"),4);

  await evaluate("Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>navigator.storage.getDirectory()});true");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"project\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form select[name=\"projectStorageMode\"]').value"),'create');
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='本地资料项目';document.querySelector('#edit-form textarea[name=\"notes\"]').value='本地目录和项目资料功能'");
  await evaluate("document.querySelector('#edit-form [data-action=\"pick-project-creation-parent\"]').click()");
  await until(()=>evaluate("document.querySelector('#project-creation-location')?.textContent.includes('已选择')"),'未选择项目资料父目录。');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  const diskProject=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='本地资料项目'&&e.folderName==='本地资料项目')"),'新项目未保存文件夹关联。');
  assert.equal(diskProject.localMaterialsUpdatedAt.length,10);
  const diskContents=await evaluate("(async()=>{const root=await navigator.storage.getDirectory();const p=await root.getDirectoryHandle('本地资料项目');const d=await p.getDirectoryHandle('FocusOS');return(await(await d.getFileHandle('项目资料.md')).getFile()).text()})()");
  assert.ok(diskContents.includes('本地目录和项目资料功能'));
  for (const folder of ['资料','文档','成果']) {
    assert.equal(await evaluate("(async()=>{const p=await(await navigator.storage.getDirectory()).getDirectoryHandle('本地资料项目');return (await p.getDirectoryHandle("+JSON.stringify(folder)+")).kind})()"),'directory');
  }
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='本地资料项目'");
  await evaluate("document.querySelector('#edit-form [data-action=\"pick-project-creation-parent\"]').click()");
  await until(()=>evaluate("document.querySelector('#project-creation-location')?.textContent.includes('已选择')"),'重名检查的父目录未选择。');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('#form-error')?.textContent.includes('已经存在同名文件夹')"),'未阻止重名项目覆盖原文件。');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.filter(e=>e.title==='本地资料项目').length"),1);
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\\\"detail\\\"][data-id=\\\""+projectId+"\\\"]').click()");
  await until(()=>evaluate("!!document.querySelector('[data-action=\"project-directory-new\"]')"),'已有项目缺少创建文件夹入口。');
  await evaluate("document.querySelector('[data-action=\"project-directory-new\"]').click()");
  await evaluate("document.querySelector('#edit-form [data-action=\"pick-project-creation-parent\"]').click()");
  await until(()=>evaluate("document.querySelector('#project-creation-location')?.textContent.includes('已选择')"),'已有项目未选择父目录。');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(e=>e.id==="+JSON.stringify(projectId)+"&&e.folderName==='科研项目')"),'已有项目未创建真实文件夹。');
  await evaluate("document.querySelector('[data-action=\"project-material-refresh\"]').click()");
  await until(()=>evaluate("document.querySelector('#toast')?.textContent.includes('项目资料已更新到本地文件夹')"),'本地项目资料未更新。');
  const existingContents=await evaluate("(async()=>{const p=await(await navigator.storage.getDirectory()).getDirectoryHandle('科研项目');const d=await p.getDirectoryHandle('FocusOS');return(await(await d.getFileHandle('项目资料.md')).getFile()).text()})()");
  assert.ok(existingContents.includes('已整理的新实验'));

  // Verify cross-module categories, inherited task categories and daily grouping.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"detail\"][data-id=\""+projectId+"\"]').click()");
  await evaluate("document.querySelector('.page-heading [data-action=\"edit\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"category\"]').value='科研/数据标注';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(e=>e.id==="+JSON.stringify(projectId)+"&&e.category==='科研/数据标注')"),'项目分类未保存。');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"settings\"]').click()");
  await evaluate("document.querySelector('[data-action=\"category-add\"]').click()");
  await evaluate("document.querySelector('#edit-form select[name=\"parentCategory\"]').value='科研';document.querySelector('#edit-form input[name=\"name\"]').value='论文研究';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.categories.includes('科研/论文研究')"),'二级分类未保存。');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  assert.equal(await evaluate("document.querySelector('[data-action=\"daily-layout\"]')"),null);
  assert.equal(await evaluate("document.querySelector('.daily-board')"),null);
  assert.equal(await evaluate("document.querySelectorAll('[data-action=\"daily-group\"]').length"),0);
  assert.equal(await evaluate("document.querySelectorAll('.daily-task-view-toolbar button').length"),3);
  assert.equal(await evaluate("document.querySelectorAll('.daily-task-view-toolbar .bulk-entry').length"),1);
  assert.equal(await evaluate("document.querySelectorAll('main .content > .bulk-entry').length"),0);
  assert.ok(Math.abs(await evaluate("document.querySelector('.daily-task-view-toolbar .bulk-entry').getBoundingClientRect().top - document.querySelector('.daily-task-view-toolbar .task-mode-switch').getBoundingClientRect().top")) < 4);
  assert.equal(await evaluate("document.querySelector('#filters').getBoundingClientRect().top < document.querySelector('.task-summary-switch').getBoundingClientRect().top"),true);

  assert.equal(await evaluate("!!document.querySelector('[data-daily-category=\"科研\"]')"),true);
  assert.equal(await evaluate("document.querySelector('[data-daily-category=\"科研\"]').textContent.includes('尝试新的实验')"),true);
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"day\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='整理客厅';document.querySelector('#edit-form input[name=\"category\"]').value='生活';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('[data-daily-category=\"生活\"]')"),'生活分类的每日任务没有分组。');
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"day\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='阅读论文';document.querySelector('#edit-form input[name=\"category\"]').value='科研/论文研究';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('[data-category-path=\"科研/论文研究\"]')"),'二级分类没有显示。');
  assert.equal(await evaluate("document.querySelector('[data-category-path=\"科研/论文研究\"]').textContent.includes('阅读论文')"),true);
  await evaluate("document.querySelector('#filters select[name=\"categoryFilter\"]').value='科研';document.querySelector('#filters').requestSubmit()");
  assert.equal(await evaluate("document.querySelectorAll('[data-daily-category=\"生活\"]').length"),0);
  assert.equal(await evaluate("!!document.querySelector('[data-category-path=\"科研/论文研究\"]')"),true);
  await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"day|rows\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.daily-grouped-list').length > 0"),true);
  assert.equal(await evaluate("document.querySelectorAll('.category-daily-groups').length"),1);
  assert.equal(await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"day|rows\"]').getAttribute('aria-pressed')"),'true');
  await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"day|cards\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.daily-grouped-list').length"),0);
  assert.equal(await evaluate("document.querySelectorAll('.category-daily-groups').length"),1);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"nav\"][data-id=\"day\"]')"),'分类视图刷新后无法打开。');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");

  assert.equal(await evaluate("!!document.querySelector('[data-daily-category=\"生活\"]')"),true);
  assert.equal(await evaluate("!!document.querySelector('[data-category-path=\"科研/论文研究\"]')"),true);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"inbox\"]').click()");
  await evaluate("document.querySelector('[data-action=\"capture\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='科研资料待整理';document.querySelector('#edit-form select[name=\"entityId\"]').value="+JSON.stringify(projectId)+";document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("Array.from(document.querySelectorAll('.inbox-row')).some(x=>x.textContent.includes('科研资料待整理'))"),'分类收集记录未保存。');
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.inbox-row')).find(x=>x.textContent.includes('科研资料待整理'))?.querySelector('.idea-category-label')?.textContent"),'科研/数据标注');
  await evaluate("document.querySelector('[data-action=\"inbox-filter\"][data-id=\"生活\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.inbox-row').length"),0);
  await evaluate("document.querySelector('[data-action=\"inbox-filter\"][data-id=\"科研\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.inbox-row').length")>=1,true);


  // Create a user template with additional fields and save a research experiment.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"experiment-templates\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.research-record').length>=4"),true);
  await evaluate("document.querySelector('[data-action=\"experiment-template-new\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"name\"]')"),'实验模板窗口未显示。');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.name.value='模型实验模板';f.elements.description.value='科研模型实验';f.elements.customFields.value=['运行设备','训练日志'].join(String.fromCharCode(10));f.querySelector('[name=\"default-objective\"]').value='比较模型性能';f.requestSubmit()})()");
  const templateId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).experimentTemplates?.find(t=>t.name==='模型实验模板')?.id"),'科研自定义模板未保存。');
  await evaluate('document.querySelector('+JSON.stringify('[data-action="experiment-template-use"][data-id="'+templateId+'|"]')+').click()');
  await until(()=>evaluate("document.querySelector('#edit-form input[name=\"templateId\"]')?.value.length>0"),'选择模板后实验编辑窗口未显示。');
  assert.equal(await evaluate("document.querySelector('#edit-form textarea[name=\"objective\"]').value"),'比较模型性能');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.title.value='研究不同损失函数';f.elements.projectId.value="+JSON.stringify(projectId)+";f.elements.status.value='running';f.elements.plannedAt.value='2026-12-03';f.querySelector('[name=\"extra-custom-0\"]').value='NVIDIA A100';f.requestSubmit()})()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).experiments?.some(x=>x.title==='研究不同损失函数')"),'科研实验未保存。');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).experiments.find(x=>x.title==='研究不同损失函数').extraFields[0].value"),'NVIDIA A100');
  await capture('research-experiment-custom-template');

  // The project timeline includes linked experiments and supports multiple reminders.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate('document.querySelector('+JSON.stringify('[data-action="detail"][data-id="'+projectId+'"]')+').click()');
  assert.ok(await evaluate("document.querySelector('.project-timeline')?.textContent.includes('研究不同损失函数')"),'项目时间线未显示关联实验。');
  await evaluate('document.querySelector('+JSON.stringify('.page-heading [data-action="reminder-settings"][data-id="entity|'+projectId+'"]')+').click()');
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"deadline\"]')"),'项目截止日期窗口未显示。');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.deadline.value='2026-12-18';f.querySelector('[data-action=\"reminder-add\"]').click();f.querySelector('[data-action=\"reminder-add\"]').click();const a=[...f.querySelectorAll('input[name=\"reminders\"]')];a[0].value='2026-12-01T09:00';a[1].value='2026-12-12T09:00';f.requestSubmit()})()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.kind==='project'&&x.deadline==='2026-12-18'&&x.reminders?.length===2)"),'项目的两次提醒未保存。');

  // Restore the previous operation and redo it without losing project associations.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"operation-history\"]').click()");
  await clickAt('[data-action="history-undo"]');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.kind==='project'&&x.reminders?.length===2)"),false);
  await clickAt('[data-action="history-redo"]');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.kind==='project'&&x.deadline==='2026-12-18'&&x.reminders?.length===2)"),true);

  // Project subcategories have their own editor, link to new tasks and share the progress timeline.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate('document.querySelector('+JSON.stringify('[data-action="detail"][data-id="'+projectId+'"]')+').click()');
  assert.equal(await evaluate("!!document.querySelector('.panel h2')&&document.body.textContent.includes('项目动态')"),true);
  assert.equal(await evaluate("document.body.textContent.includes('操作历史与日志')"),false);
  await evaluate("document.querySelector('[data-action=\"task-step-add\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'添加任务子分类');
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='数据分析';document.querySelector('#edit-form [name=\"notes\"]').value='记录数据分析进展';document.querySelector('#edit-form').requestSubmit()");
  const projectStepId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.kind==='project')?.steps?.find(s=>s.title==='数据分析')?.id"),'项目任务子分类未保存');
  assert.ok(await evaluate("document.body.textContent.includes('记录数据分析进展')"));
  await evaluate('document.querySelector('+JSON.stringify('[data-action="project-step-task-new"][data-id="'+projectId+'|'+projectStepId+'"]')+').click()');
  assert.equal(await evaluate("document.querySelector('#edit-form [name=\"projectId\"]').value"),projectId);
  assert.equal(await evaluate("document.querySelector('#edit-form [name=\"projectStepId\"]').value"),projectStepId);
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='子分类关联测试任务';document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='子分类关联测试任务')?.projectStepId"),projectStepId);
  assert.ok(await evaluate("document.querySelector('.task-step-linked')?.textContent.includes('子分类关联测试任务')"));
  await evaluate('document.querySelector('+JSON.stringify('[data-action="progress-add"][data-id="step|'+projectId+'|'+projectStepId+'"]')+').click()');
  await evaluate("document.querySelector('#edit-form [name=\"text\"]').value='已经完成第一阶段数据清洗';document.querySelector('#edit-form [name=\"percent\"]').value='40';document.querySelector('#edit-form').requestSubmit()");
  assert.ok(await evaluate("document.querySelector('[aria-label=\"项目动态\"]')?.textContent.includes('已经完成第一阶段数据清洗')"));
  assert.ok(await evaluate("document.querySelector('[aria-label=\"关联任务进展\"]')?.textContent.includes('子分类关联测试任务')"));
  await evaluate('document.querySelector('+JSON.stringify('[data-action="progress-add"][data-id="step|'+projectId+'|'+projectStepId+'"]')+').click()');
  assert.equal(await evaluate("document.querySelector('.task-progress-history-heading h3')?.textContent"),'进展记录（1）');
  assert.equal(await evaluate("document.querySelector('.task-progress-history .timeline .long-text')?.textContent"),'已经完成第一阶段数据清洗');
  assert.ok(await evaluate("document.querySelector('.task-progress-history .timeline')?.textContent.includes('40%')"));
  await evaluate("document.querySelector('#edit-form .task-progress-history [data-action=\"progress-edit\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title')?.textContent"),'编辑任务进展');
  assert.equal(await evaluate("document.querySelector('#edit-form textarea[name=\"text\"]').value"),'已经完成第一阶段数据清洗');
  await evaluate("document.querySelector('#edit-form [data-action=\"progress-new\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title')?.textContent"),'记录任务进展');
  assert.equal(await evaluate("document.querySelector('.task-progress-history .timeline')!==null"),true);
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  await evaluate("document.querySelector('[data-action=\"activity-filter\"][data-id=\"operation\"]').click()");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"项目动态\"]')?.textContent.includes('已经完成第一阶段数据清洗')"),false);
  await evaluate("document.querySelector('[data-action=\"activity-filter\"][data-id=\"progress\"]').click()");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"项目动态\"]')?.textContent.includes('已经完成第一阶段数据清洗')"),true);
  await evaluate('document.querySelector('+JSON.stringify('[data-action="progress-history"][data-id="step|'+projectId+'|'+projectStepId+'"]')+').click()');
  assert.ok(await evaluate("document.querySelector('#edit-form')?.textContent.includes('已经完成第一阶段数据清洗')"));
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");

  // The project subcategory selector must contain only subcategories of the selected project.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='第二个筛选测试项目';document.querySelector('#edit-form [name=\"projectStorageMode\"]').value='record';document.querySelector('#edit-form').requestSubmit()");
  const secondProjectId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.kind==='project'&&e.title==='第二个筛选测试项目')?.id"),'第二个测试项目未保存');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"day\"]').click()");
  await evaluate(`(()=>{const e=document.querySelector('#edit-form [name="projectId"]');e.value='${secondProjectId}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.value)"),['']);
  assert.equal(await evaluate("document.querySelector('#project-step-select').disabled"),true);
  assert.ok(await evaluate("document.querySelector('#project-step-help').textContent.includes('尚未创建任务子分类')"));
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate('document.querySelector('+JSON.stringify('[data-action="detail"][data-id="'+secondProjectId+'"]')+').click()');
  await evaluate("document.querySelector('[data-action=\"task-step-add\"]').click()");
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='第二个项目的独立子分类';document.querySelector('#edit-form').requestSubmit()");
  const secondStepId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='第二个筛选测试项目')?.steps?.find(step=>step.title==='第二个项目的独立子分类')?.id"),'第二个项目子分类未保存');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  await evaluate("document.querySelector('[data-action=\"new\"][data-id=\"day\"]').click()");
  await evaluate(`(()=>{const e=document.querySelector('#edit-form [name="projectId"]');e.value='${projectId}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.textContent.trim())"),['不关联项目子分类','数据分析']);
  await evaluate(`document.querySelector('#project-step-select').value='${projectStepId}'`);
  await evaluate(`(()=>{const e=document.querySelector('#edit-form [name="projectId"]');e.value='${secondProjectId}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.textContent.trim())"),['不关联项目子分类','第二个项目的独立子分类']);
  assert.equal(await evaluate("document.querySelector('#project-step-select').value"),'');
  await evaluate(`document.querySelector('#project-step-select').value='${secondStepId}'`);
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='只关联第二个项目的任务';document.querySelector('#edit-form').requestSubmit()");
  const secondTaskId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='只关联第二个项目的任务')?.id"),'关联第二个项目的任务未保存');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.id==='${secondTaskId}').projectStepId`),secondStepId);
  await evaluate(`document.querySelector('[data-action="detail"][data-id="${secondTaskId}"]').click()`);
  await evaluate(`document.querySelector('.page-heading [data-action="edit"][data-id="${secondTaskId}"]').click()`);
  assert.equal(await evaluate("document.querySelector('#project-step-select').value"),secondStepId);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.value)"),['',secondStepId]);
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"global-board\"]').click()");
  await evaluate("document.querySelector('[data-action=\"board-new\"]').click()");
  await evaluate(`(()=>{const e=document.querySelector('#edit-form [name="projectId"]');e.value='${projectId}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.value)"),['',projectStepId]);
  await evaluate(`(()=>{const e=document.querySelector('#edit-form [name="projectId"]');e.value='${secondProjectId}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  assert.deepEqual(await evaluate("[...document.querySelector('#project-step-select').options].map(e=>e.value)"),['',secondStepId]);
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");

  // Dated partial progress keeps the task active; percentages appear only after manual input.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");

  const progressTarget=await evaluate("document.querySelector('.work-card [data-action=\"progress-add\"]')?.dataset.id");
  assert.ok(progressTarget?.startsWith('entity|'),'每日任务应当提供记录进展入口。');
  await evaluate(`document.querySelector('[data-action="progress-add"][data-id="${progressTarget}"]').click()`);
  await evaluate("document.querySelector('#edit-form [name=\"text\"]').value='已完成部分模型训练';document.querySelector('#edit-form').requestSubmit()");
  const progressId=progressTarget.split('|')[1];
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.progressEntries?.[0]?.text`),'已完成部分模型训练');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.status`),'active');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.progressPercent`),null);
  await evaluate(`document.querySelector('[data-action="progress-add"][data-id="${progressTarget}"]').click()`);
  await evaluate("document.querySelector('#edit-form [name=\"text\"]').value='继续训练并分析结果';document.querySelector('#edit-form [name=\"percent\"]').value='45';document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.progressPercent`),45);
  assert.ok(await evaluate(`!!document.querySelector('[data-action="progress-add"][data-id="${progressTarget}"]').closest('.work-card').querySelector('progress')`));

  // Recent work on the dashboard includes only active unfinished tasks.
  await evaluate(`document.querySelector('[data-action="detail"][data-id="${progressId}"]').click()`);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  await evaluate(`document.querySelector('[data-done="${progressId}"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.status`),'done');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  assert.equal(await evaluate(`!!document.querySelector('[data-dashboard-widget="recent"] [data-action="detail"][data-id="${progressId}"]')`),false);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  await evaluate(`document.querySelector('[data-done="${progressId}"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==='${progressId}')?.status`),'active');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  assert.equal(await evaluate(`!!document.querySelector('[data-dashboard-widget="recent"] [data-action="detail"][data-id="${progressId}"]')`),true);
  assert.equal(await evaluate(`!!document.querySelector('[data-dashboard-widget="recent"] [data-action="detail"][data-id="${projectId}"]')`),false);

  // Obsidian sync starts enabled and exports planning tasks into monthly notes.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"obsidian-sync\"]').click()");
  assert.equal(await evaluate("document.querySelector('#obsidian-sync-settings [name=\"enabled\"]').checked"),true);
  await evaluate("(()=>{const f=document.querySelector('#obsidian-sync-settings');f.elements.relativePath.value='研究同步/Tasks';f.elements.intervalMinutes.value='5';f.requestSubmit()})()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.obsidian-export.v1')).intervalMinutes"),5);
  await evaluate("Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>navigator.storage.getDirectory()});true");
  await evaluate("document.querySelector('[data-action=\"obsidian-sync-select\"]').click()");
  try {
    await until(()=>evaluate("!!JSON.parse(localStorage.getItem('focusos.obsidian-export.v1')).lastAt"),'Obsidian 导出未保存同步时间。',25000);
  } catch (error) {
    const warning=await evaluate("document.querySelector('.warning[role=\"alert\"]')?.textContent || document.querySelector('#toast')?.textContent || '未找到页面提示'");
    throw Error(error.message+'；页面提示：'+warning);
  }
  const exportedFilename=await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(e=>e.title==='阅读论文').period.slice(0,7)+'.md'");
  const exportedDay=await evaluate(`(async()=>{const r=await navigator.storage.getDirectory();const d=await(await r.getDirectoryHandle('研究同步')).getDirectoryHandle('Tasks');return(await(await d.getFileHandle(${JSON.stringify(exportedFilename)})).getFile()).text()})()`);
  assert.ok(exportedDay.includes('阅读论文')&&exportedDay.includes('<!-- focusos-id:'),'每日任务未正确导出。');
  const exportedMonth=await evaluate(`(async()=>{const r=await navigator.storage.getDirectory();const d=await(await r.getDirectoryHandle('研究同步')).getDirectoryHandle('Tasks');return(await(await d.getFileHandle(${JSON.stringify(exportedFilename)})).getFile()).text()})()`);
  assert.ok(exportedMonth.includes('数据标注调研')&&exportedMonth.includes('标注软件比较'),'多级任务环节未导出。');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.obsidian-export.v1')).relativePath"),'研究同步/Tasks');
  await capture('obsidian-task-sync');

  // A manually changed generated note must remain untouched.
  await evaluate(`(async()=>{const r=await navigator.storage.getDirectory();const d=await(await r.getDirectoryHandle('研究同步')).getDirectoryHandle('Tasks');const f=await d.getFileHandle(${JSON.stringify(exportedFilename)});const old=await(await f.getFile()).text();const w=await f.createWritable();await w.write(old+'手动添加的内容');await w.close();})()`);
  await evaluate("document.querySelector('[data-action=\"obsidian-sync-now\"]').click()");
  await until(()=>evaluate("document.querySelector('.warning[role=\"alert\"]')?.textContent.includes('手动修改')"),'外部修改文件后没有阻止覆盖。',15000);
  const protectedText=await evaluate(`(async()=>{const r=await navigator.storage.getDirectory();const d=await(await r.getDirectoryHandle('研究同步')).getDirectoryHandle('Tasks');return(await(await d.getFileHandle(${JSON.stringify(exportedFilename)})).getFile()).text()})()`);
  assert.ok(protectedText.endsWith('手动添加的内容'),'同步覆盖了用户手动修改的笔记。');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.ok(await evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")<=4,'Obsidian 设置页移动端出现水平溢出。');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});

  // Reimbursement records: link to a project and task, keep local material access, update status.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"reimbursements\"]').click()");
  assert.ok(await evaluate("document.querySelector('.page-heading h2')?.textContent.includes('报销记录')"));
  assert.equal(await evaluate("document.querySelectorAll('.reimbursement-row').length"),0);
  await evaluate("document.querySelector('[data-action=\"reimbursement-new\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'新建报销记录');
  await evaluate(`(()=>{const form=document.querySelector('#edit-form');
    form.elements.title.value='购买科研实验耗材';
    form.elements.amount.value='398.50';
    form.elements.currency.value='CNY';
    form.elements.projectId.value='${secondProjectId}';
    form.elements.projectId.dispatchEvent(new Event('change',{bubbles:true}));
    form.elements.taskLink.value='entity:${secondTaskId}';
    form.elements.projectStepId.value='${secondStepId}';
    form.elements.notes.value='请保存正式发票';
    form.elements.materialsPrepared.checked=true;
    document.querySelector('[data-action="reminder-add"]').click();
    document.querySelector('#task-reminder-list input[name="reminders"]').value='2026-12-09T09:00';
  })()`);
  assert.equal(await evaluate("document.querySelector('#reimbursement-task').value"),'entity:'+secondTaskId);
  assert.deepEqual(await evaluate("[...document.querySelector('#reimbursement-step').options].map(x=>x.value)"),['',secondStepId]);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const folder=await root.getDirectoryHandle('报销测试材料',{create:true});
    const file=await folder.getFileHandle('发票.txt',{create:true});
    const writer=await file.createWritable();
    await writer.write('测试材料文件');await writer.close();
    Object.defineProperty(window,'showDirectoryPicker',{configurable:true,value:async()=>folder});
  })()`);
  await evaluate("document.querySelector('[data-action=\"reimbursement-folder-pick\"]').click()");
  await until(()=>evaluate("document.querySelector('#edit-form [name=\"folderName\"]').value==='报销测试材料'"),'本地报销材料文件夹未选择');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  const receiptId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).reimbursements?.find(r=>r.title==='购买科研实验耗材')?.id"),'报销记录未保存');
  const receiptData=await evaluate(`(()=>{const r=JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(x=>x.id==='${receiptId}');
    return {amount:r.amount,currency:r.currency,projectId:r.projectId,entityId:r.entityId,
      stepId:r.projectStepId,reminders:r.reminders.length,folderName:r.folderName,
      prepared:r.materialsPrepared,status:r.status}})()`);
  assert.deepEqual(receiptData,{amount:398.5,currency:'CNY',projectId:secondProjectId,
    entityId:secondTaskId,stepId:secondStepId,reminders:1,folderName:'报销测试材料',
    prepared:true,status:'pending'});
  await until(()=>evaluate("document.querySelector('.reimbursement-folder-panel')?.textContent.includes('报销测试材料')"),'报销详情或本地目录关联未呈现');
  await evaluate(`document.querySelector('[data-action="reimbursement-folder-files"][data-id="${receiptId}"]').click()`);
  await until(()=>evaluate("document.querySelector('.reimbursement-files')?.textContent.includes('发票.txt')"),'本地发票文件未展示');
  await evaluate(`document.querySelector('[data-action="reimbursement-status"][data-id="${receiptId}|submitted"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(x=>x.id==='${receiptId}').status`),'submitted');
  await evaluate("document.querySelector('[data-action=\"reimbursement-back\"]').click()");
  await evaluate("document.querySelector('[data-action=\"reimbursement-filter\"][data-id=\"submitted\"]').click()");
  assert.ok(await evaluate("document.querySelector('.reimbursement-row')?.textContent.includes('购买科研实验耗材')"));
  await evaluate("document.querySelector('[data-action=\"reimbursement-bulk-toggle\"]').click()");
  await evaluate(`document.querySelector('[data-reimbursement-select="${receiptId}"]').click()`);
  await evaluate("document.querySelector('[data-action=\"reimbursement-bulk-status\"][data-id=\"reimbursed\"]').click()");
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(x=>x.id==='${receiptId}').status`),'reimbursed');
  // Direct checkboxes advance each reimbursement through pending, submitted and reimbursed.
  await evaluate("document.querySelector('[data-action=\"reimbursement-filter\"][data-id=\"all\"]').click()");
  await evaluate("document.querySelector('[data-action=\"reimbursement-bulk-toggle\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('[data-reimbursement-select]').length"),0);
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${receiptId}"]').checked`),true);
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${receiptId}"]').disabled`),true);
  await evaluate("document.querySelector('[data-action=\"reimbursement-new\"]').click()");
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='直接勾选报销流程';document.querySelector('#edit-form').requestSubmit()");
  const directId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(r=>r.title==='直接勾选报销流程')?.id"),'直接勾选测试记录未保存');
  await until(()=>evaluate("!!document.querySelector('[data-action=\"reimbursement-back\"]')"),'新报销记录详情未显示');
  await evaluate("document.querySelector('[data-action=\"reimbursement-back\"]').click()");
  await until(()=>evaluate(`!!document.querySelector('[data-reimbursement-advance="${directId}"]')`),'直接勾选控件未显示');
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').checked`),false);
  await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(r=>r.id==='${directId}').status`),'submitted');
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').checked`),false);
  await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(r=>r.id==='${directId}').status`),'reimbursed');
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').checked`),true);
  assert.equal(await evaluate(`document.querySelector('[data-reimbursement-advance="${directId}"]').disabled`),true);
  assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).reimbursements.find(r=>r.id==='${directId}').history.map(e=>e.status)`),['pending','submitted','reimbursed']);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate(`document.querySelector('[data-action="detail"][data-id="${secondProjectId}"]').click()`);
  assert.ok(await evaluate("document.body.textContent.includes('购买科研实验耗材')"));
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"home\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"reimbursements\"]')"),false);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  await evaluate("document.querySelector('.wb-config-item[data-dashboard-drag=\"reimbursements\"] [data-action=\"dashboard-toggle\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('[data-dashboard-widget=\"reimbursements\"]')"),true);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");


  // Software records include the real FocusOS repository, features and GitHub timeline.
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects.length"),1);
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects[0].repository"),'harrissherlock/-focusos');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects[0].features.length"),8);
  await evaluate("window.__softwareOriginalFetch=window.fetch;window.fetch=(path,options)=>String(path).includes('/api/software-github?')?Promise.resolve(Response.json({repository:'harrissherlock/-focusos',branch:'snapshot/focusos-2026-11-local-first',from:'2026-11-26',to:'2026-12-02',commits:[{sha:'abcdef0123456789',date:new Date().toISOString(),message:'Add software development records',url:'https://github.com/harrissherlock/-focusos/commit/abcdef0123456789'}],runs:[{id:13,date:new Date().toISOString(),name:'CI',status:'completed',conclusion:'success',url:'https://github.com/harrissherlock/-focusos/actions/runs/13'}],pulls:[],warnings:[]})):window.__softwareOriginalFetch(path,options)");
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"software\"]').click()");
  assert.ok(await evaluate("document.querySelector('.page-heading h2')?.textContent.includes('软件开发记录')"));
  assert.ok(await evaluate("document.querySelector('.software-project-card')?.textContent.includes('FocusOS')"));
  assert.ok(await evaluate("document.querySelector('.software-stat:last-child')?.textContent.includes('8')"));
  await evaluate("document.querySelector('[data-action=\"software-open\"][data-id=\"software-focusos\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.software-section-switch [data-action=\"software-section\"]').length"),4);
  await until(()=>evaluate("document.querySelector('.software-history-panel')?.textContent.includes('Add software development records')"),'GitHub 开发记录未显示');
  await evaluate("document.querySelector('[data-action=\"software-section\"][data-id=\"done\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.software-feature-card').length"),8);
  await evaluate("document.querySelector('[data-action=\"software-feature-new\"]').click()");
  await evaluate("document.querySelector('#edit-form [name=\"title\"]').value='集成软件更新提醒';document.querySelector('#edit-form [name=\"description\"]').value='在软件总览中提示新提交';document.querySelector('#edit-form').requestSubmit()");
  const newSoftwareFeature=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects[0].features.find(f=>f.title==='集成软件更新提醒')?.id"),'新的软件需求未保存');
  assert.ok(await evaluate("document.querySelector('.software-feature-card')?.textContent.includes('集成软件更新提醒')"));
  await evaluate("document.querySelector('[data-action=\"software-feature-status\"][data-id=\"software-focusos|"+newSoftwareFeature+"|doing\"]').click()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects[0].features.find(f=>f.id==='"+newSoftwareFeature+"').status"),'doing');
  await evaluate("document.querySelector('[data-action=\"software-section\"][data-id=\"overview\"]').click()");
  await evaluate("document.querySelector('[data-action=\"software-timeline-open\"]').click()");
  await until(()=>evaluate("document.querySelector('.software-timeline')?.textContent.includes('CI')"),'开发时间线未显示自动化测试记录');
  await evaluate("document.querySelector('[data-action=\"software-history-mode\"][data-id=\"summary\"]').click()");
  assert.ok(await evaluate("document.querySelector('.software-summary')?.textContent.includes('Add software development records')"));
  await evaluate("document.querySelector('[data-action=\"software-summary-edit\"]').click()");
  await evaluate("document.querySelector('#edit-form textarea[name=\"text\"]').value='软件开发本周完成更新记录与测试';document.querySelector('#edit-form').requestSubmit()");
  assert.ok(await evaluate("document.querySelector('.software-summary')?.textContent.includes('软件开发本周完成更新记录与测试')"));
  await evaluate("document.querySelector('[data-action=\"software-timeline-back\"]').click()");
  await evaluate("document.querySelector('[data-action=\"software-edit\"][data-id=\"software-focusos\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form [name=\"folderPath\"]')"),null);
  assert.equal(await evaluate("document.querySelector('#edit-form [data-action=\"software-folder-pick\"]')"),null);
  await evaluate("document.querySelector('#edit-form [name=\"description\"]').value='个人任务规划软件';document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).softwareProjects[0].description"),'个人任务规划软件');
  await evaluate("document.querySelector('[data-action=\"software-back\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.software-project-card').length"),1);
  await capture('software-development-overview');

  // All planning periods offer completion counts and both task display modes.
  for(const kind of ['month','week','day']){
    await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\""+kind+"\"]').click()");

    assert.equal(await evaluate("document.querySelectorAll('.task-summary-switch button').length"),3);
    const total=await evaluate("Number(document.querySelector('.task-summary-switch [data-id=\"all\"] strong').textContent)");
    const done=await evaluate("Number(document.querySelector('.task-summary-switch [data-id=\"done\"] strong').textContent)");
    const open=await evaluate("Number(document.querySelector('.task-summary-switch [data-id=\"open\"] strong').textContent)");
    assert.equal(total,done+open);
    await evaluate("document.querySelector('.task-summary-switch [data-id=\"done\"]').click()");
    assert.equal(await evaluate("document.querySelector('.task-summary-switch [data-id=\"done\"]').getAttribute('aria-pressed')"),'true');
    await evaluate("document.querySelector('.task-summary-switch [data-id=\"all\"]').click()");
    await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\""+kind+"|rows\"]').click()");
    assert.ok(await evaluate("document.querySelector('.task-list')!==null"));
    if(kind==='day')assert.equal(await evaluate("document.querySelectorAll('.category-daily-groups').length"),1);
    await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\""+kind+"|cards\"]').click()");
    assert.ok(await evaluate("document.querySelector('.task-list')===null"));
  }
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  for(const kind of ['project','month','week','day']){
    await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\""+kind+"\"]').click()");
    assert.equal(await evaluate("document.querySelectorAll('[data-view-toolbar=\""+kind+"\"] .task-mode-switch button').length"),2);
    assert.equal(await evaluate("document.querySelectorAll('[data-view-toolbar=\""+kind+"\"] svg').length"),2);
    assert.equal(await evaluate("document.querySelector('[data-view-toolbar=\""+kind+"\"]').getBoundingClientRect().right <= document.querySelector('main').getBoundingClientRect().right + 2"),true);
  }
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"project|rows\"]').click()");
  assert.ok(await evaluate("document.querySelector('.task-list')!==null"));
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"global-board\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('[data-view-toolbar=\"global-board\"] svg').length"),2);
  await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"global-board|rows\"]').click()");
  assert.ok(await evaluate("document.querySelector('.task-list')!==null"));
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"backlog\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('[data-view-toolbar=\"backlog\"] svg').length"),2);
  await evaluate("document.querySelector('[data-action=\"task-view-mode\"][data-id=\"backlog|rows\"]').click()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.taskViews.backlog"),'rows');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"settings\"]').click()");
  assert.ok(await evaluate("document.querySelector('[aria-label=\"任务颜色设置\"]')!==null"));
  await evaluate("(()=>{const el=document.querySelector('[data-task-type-color=\"day\"]');el.value='#345678';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.taskTypeColors.day"),'#345678');
  const colorCategory=await evaluate("document.querySelector('[data-task-category-color]')?.dataset.taskCategoryColor");
  if(colorCategory){
    await evaluate("(()=>{const el=document.querySelector('[data-task-category-color]');el.value='#123456';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).settings.taskCategoryColors["+JSON.stringify(colorCategory)+"]"),'#123456');
  }


  // Shopping checklist: linked item, category colors, view switching, filtering and completion.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"shopping\"]').click()");
  assert.ok(await evaluate("document.querySelector('.page-heading h2')?.textContent.includes('购物清单')"));
  assert.equal(await evaluate("document.querySelectorAll('.shopping-stats button').length"),3);
  await evaluate("document.querySelector('[data-action=\"shopping-new\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'新增购物物品');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.title.value='购物测试移动硬盘';f.elements.category.value='科研/电子设备';f.elements.quantity.value='2';f.elements.unit.value='个';f.elements.notes.value='2TB 固态硬盘';f.elements.entityId.value="+JSON.stringify(secondTaskId)+";f.requestSubmit();})()");
  const shoppingId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.title==='购物测试移动硬盘')?.id"),'购物物品未保存');
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.id==='${shoppingId}').entityId`),secondTaskId);
  assert.equal(await evaluate("document.querySelectorAll('.shopping-category-section').length"),1);
  assert.ok(await evaluate("document.querySelector('[data-shopping-category=\"科研\"]')!==null"));
  assert.equal(await evaluate("document.querySelector('.shopping-item').getAttribute('style').includes('--shopping-color')"),true);
  assert.ok(await evaluate("document.querySelector('.shopping-item-text').getBoundingClientRect().width >= 130"),'图块内物品文字区域过窄');
  assert.ok(await evaluate("(()=>{const card=document.querySelector('.shopping-item'),text=card.querySelector('.shopping-item-text'),actions=card.querySelector('.shopping-item-actions');return text.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top+2})()"),'图块操作按钮占据了文字位置');
  assert.ok(await evaluate("(()=>{const title=document.querySelector('.shopping-title');const r=title.getBoundingClientRect();return r.width>=130&&r.height<60})()"),'购物物品名称发生异常纵向换行');
  await evaluate(`document.querySelector('[data-shopping-done="${shoppingId}"]').click()`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.id==='${shoppingId}').done`),true);
  await evaluate("document.querySelector('[data-action=\"shopping-status\"][data-id=\"open\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.shopping-item').length"),0);
  await evaluate("document.querySelector('[data-action=\"shopping-status\"][data-id=\"done\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.shopping-item').length"),1);
  assert.equal(await evaluate("document.querySelectorAll('.shopping-layout-switch svg').length"),2);
  assert.equal(await evaluate("document.querySelectorAll('.shopping-layout-switch button[aria-pressed]').length"),2);
  await evaluate("document.querySelector('[data-action=\"shopping-view\"][data-id=\"rows\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.shopping-rows .shopping-item').length"),1);
  assert.ok(await evaluate("document.querySelector('.shopping-rows .shopping-title').getBoundingClientRect().width>=130"),'列表展示文字区域过窄');
  await evaluate("document.querySelector('[data-action=\"shopping-group-toggle\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.shopping-category-section').length"),0);
  await evaluate("document.querySelector('[data-action=\"shopping-group-toggle\"]').click()");
  await evaluate("document.querySelector('[data-action=\"shopping-bulk-toggle\"]').click()");
  await evaluate(`document.querySelector('[data-shopping-select="${shoppingId}"]').click()`);
  await evaluate("document.querySelector('[data-action=\"shopping-bulk-open\"]').click()");
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.id==='${shoppingId}').done`),false);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"day\"]').click()");
  await evaluate(`document.querySelector('[data-action="detail"][data-id="${secondTaskId}"]').click()`);
  assert.ok(await evaluate("document.body.textContent.includes('关联购物物品')"));
  assert.ok(await evaluate("document.body.textContent.includes('购物测试移动硬盘')"));
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"shopping\"]').click()");
  // Calendar can create a daily task directly on the selected date.
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"calendar\\\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('[data-action=\\\"calendar-task-new\\\"]').length"),1);
  assert.equal(await evaluate("document.querySelectorAll('[data-action=\\\"event-new\\\"]').length"),1);
  const calendarTarget='2026-12-16';
  await evaluate("document.querySelector('[data-action=\\\"calendar-day\\\"][data-id=\\\"2026-12-16\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"calendar-day\\\"][data-id=\\\"2026-12-16\\\"]').getAttribute('aria-pressed')"),'true');
  await evaluate("document.querySelector('[data-action=\\\"calendar-task-new\\\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\\\"period\\\"]').value"),calendarTarget);
  await evaluate("document.querySelector('#edit-form input[name=\\\"title\\\"]').value='日历直接创建任务';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(e=>e.title==='日历直接创建任务'&&e.kind==='day'&&e.period==='2026-12-16')"),'日历任务未保存到指定日期');
  assert.equal(await evaluate("document.querySelector('[data-action=\\\"calendar-day\\\"][data-id=\\\"2026-12-16\\\"]').textContent.includes('0/1')"),true);
  // Shopping conversion follows inbox conversion, and keeps the shopping record linked to its task.
  await evaluate("document.querySelector('[data-action=\\\"nav\\\"][data-id=\\\"shopping\\\"]').click()");
  await evaluate("document.querySelector('[data-action=\"shopping-status\"][data-id=\"all\"]').click()");
  await evaluate("document.querySelector('[data-action=\"shopping-new\"]').click()");
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.title.value='待整理的购买事项';f.elements.category.value='生活/日用品';f.elements.quantity.value='3';f.elements.unit.value='包';f.elements.notes.value='周末采购';f.requestSubmit();})()");
  const convertShoppingId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.title==='待整理的购买事项')?.id"),'购物物品未保存');
  await evaluate(`document.querySelector('[data-action="shopping-convert"][data-id="${convertShoppingId}"]').click()`);
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'整理为规划事项');
  await evaluate("document.querySelector('#edit-form select[name=\"kind\"]').value='week';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"shoppingId\"]')"),'未打开购物事项编辑');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value"),'待整理的购买事项');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\"category\"]').value"),'生活/日用品');
  assert.ok(await evaluate("document.querySelector('#edit-form textarea[name=\"notes\"]').value.includes('3 包')"));
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  const createdShoppingTask=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.find(x=>x.id==="+JSON.stringify(convertShoppingId)+")?.entityId"),'未建立购物关联');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(x=>x.id==="+JSON.stringify(createdShoppingTask)+")?.kind"),'week');
  assert.ok(await evaluate("document.querySelector('[data-action=\"detail\"][data-id="+JSON.stringify(createdShoppingTask)+"]')!==null"));
  assert.ok(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).shoppingItems.some(x=>x.id==="+JSON.stringify(convertShoppingId)+")"));

  // Insight records can be created from projects and viewed or converted later.
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"project\"]').click()");
  await evaluate("document.querySelector('[data-action=\"detail\"][data-id=\""+projectId+"\"]').click()");
  assert.ok(await evaluate("!!document.querySelector('[data-action=\"insight-new\"][data-id=\""+projectId+"\"]')"));
  await evaluate("document.querySelector('[data-action=\"insight-new\"][data-id=\""+projectId+"\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'记录感悟');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.title.value='项目复盘感悟';f.elements.body.value='**改进实验设计**并记录方法';f.elements.date.value='2026-12-13';f.elements.tags.value='实验,方法';f.elements.important.value='important';f.querySelector('[data-category-picker]').value='技术思考';f.querySelector('[data-category-picker]').dispatchEvent(new Event('change',{bubbles:true}));f.requestSubmit();})()");
  const insightId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(x=>x.title==='项目复盘感悟')?.id"),'感悟记录未保存');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(x=>x.id==="+JSON.stringify(insightId)+")?.entityId"),projectId);
  assert.ok(await evaluate("document.querySelector('[aria-label=\"关联感悟记录\"]').textContent.includes('项目复盘感悟')"));
  await evaluate("document.querySelector('[data-action=\"insight-convert-idea\"][data-id=\""+insightId+"\"]').click()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inspirations.some(x=>x.title==='项目复盘感悟')"),true);
  await evaluate("document.querySelector('[data-action=\"insight-convert-task\"][data-id=\""+insightId+"\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'将感悟整理为任务');
  await evaluate("document.querySelector('#edit-form [name=\"kind\"]').value='week';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('#edit-form [name=\"insightId\"]')"),'感悟任务表单未打开');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value"),'项目复盘感悟');
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  const insightConvertedTask=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(x=>x.id==="+JSON.stringify(insightId)+")?.convertedTaskId"),'感悟任务转换未保存');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.some(x=>x.id==="+JSON.stringify(insightConvertedTask)+")"),true);
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"insights\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.insight-stats button').length"),4);
  assert.ok(await evaluate("document.querySelector('.insight-card h3').textContent.includes('项目复盘感悟')"));
  await evaluate("document.querySelector('[data-action=\"insight-view\"][data-id=\"timeline\"]').click()");
  assert.ok(await evaluate("document.querySelector('.insight-timeline')!==null"));
  await evaluate("document.querySelector('#insight-category').value='技术思考';document.querySelector('#insight-category').dispatchEvent(new Event('change',{bubbles:true}))");
  assert.equal(await evaluate("document.querySelectorAll('.insight-card').length"),1);
  await evaluate("document.querySelector('[data-action=\"insight-view\"][data-id=\"rows\"]').click()");
  assert.ok(await evaluate("document.querySelector('.insight-list')!==null"));
  await evaluate("document.querySelector('[data-action=\"insight-edit\"][data-id=\""+insightId+"\"]').click()");
  assert.equal(await evaluate("document.querySelector('#edit-form textarea[name=\"body\"]').value"),'**改进实验设计**并记录方法');
  await evaluate("document.querySelector('#edit-form [data-action=\"close\"]').click()");
  console.log('Browser verification passed: undo/redo, experiments, templates, deadlines, multi-reminders, Obsidian exports, dashboard and project files.');


} finally {
  try{ws?.close();}catch{}
  chromeProcess?.kill();
  app.kill();
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
