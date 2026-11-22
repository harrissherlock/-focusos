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
    if(result.exceptionDetails)throw Error(result.exceptionDetails.text);
    return result.result.value;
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
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),1);
  assert.equal(await evaluate("!!document.querySelector('.wb-start-panel')"),true);
  assert.equal(await evaluate("!!document.querySelector('.wb-empty-note')"),true);
  await capture('dashboard-empty-desktop');
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),false);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),true);
  assert.equal(await evaluate("document.querySelectorAll('.wb-config-item').length"),8);

  await evaluate("document.querySelector('[data-action=\"dashboard-toggle\"][data-id=\"today\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('.wb-widget-shell[data-dashboard-drag=\"today\"]')"),false);
  assert.equal(await evaluate("document.querySelector('.wb-config-item[data-dashboard-drag=\"today\"] button[data-action=\"dashboard-toggle\"]').textContent.trim()"),'显示');

  const moved=await evaluate("document.querySelectorAll('.wb-config-item')[1].dataset.dashboardDrag");
  await evaluate("document.querySelector('.wb-config-item[data-dashboard-drag=\"'+document.querySelectorAll('.wb-config-item')[1].dataset.dashboardDrag+'\"] button[data-action=\"dashboard-move\"][data-id$=\"|-1\"]').click()");
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),moved);

  await evaluate("document.querySelector('[data-action=\"dashboard-width\"][data-id=\"projects\"]').click()");
  assert.equal(await evaluate("document.querySelector('.wb-widget-shell[data-dashboard-drag=\"projects\"]').classList.contains('wb-wide')"),true);
  await evaluate("const input=document.querySelector('#dashboard-limit');input.value='7';input.dispatchEvent(new Event('change',{bubbles:true}));");
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'7');

  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('.wb-dashboard-editor')"),false);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"dashboard-config\"]')"),'刷新后未正常加载首页。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),0);
  assert.equal(await evaluate("!!document.querySelector('.wb-start-panel')"),true);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),7);
  assert.equal(await evaluate("document.querySelector('.wb-widget-shell.wb-wide>.panel')!==null"),true);
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'7');
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),moved);
  await evaluate("document.querySelector('[data-action=\"dashboard-reset\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),8);
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell.wb-wide').length"),0);
  assert.equal(await evaluate("document.querySelector('#dashboard-limit').value"),'5');
  const dragged=await evaluate("document.querySelectorAll('.wb-config-item')[3].dataset.dashboardDrag");
  await evaluate("const rows=[...document.querySelectorAll('.wb-config-item')];const transfer=new DataTransfer();rows[3].dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:transfer}));const bounds=rows[0].getBoundingClientRect();rows[0].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:bounds.top+2}));rows[0].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:bounds.top+2}));");
  assert.equal(await evaluate("document.querySelector('.wb-config-item').dataset.dashboardDrag"),dragged);
  assert.equal(await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"import-center\"]')===null"),true);
  assert.equal(await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"obsidian\"]')!==null"),true);
  await evaluate("document.querySelector('#dashboard-show-empty').click()");
  assert.equal(await evaluate("document.querySelector('#dashboard-show-empty').checked"),true);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),8);
  await send('Page.reload',{ignoreCache:true});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"dashboard-config\"]')"),'显示空模块的设置未保存。');
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),8);
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  await evaluate("document.querySelector('#dashboard-show-empty').click()");
  await evaluate("document.querySelector('[data-action=\"dashboard-reset\"]').click()");
  await evaluate("document.querySelector('[data-action=\"dashboard-config\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),1);
  assert.equal(await evaluate("!!document.querySelector('.wb-start-panel')"),true);
  await evaluate("document.querySelector('.wb-primary-empty [data-action=\"new\"][data-id=\"day\"]').click()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"title\"]')"),'新建每日任务窗口未打开。');
  await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value='整理论文实验数据';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("document.querySelector('.wb-task-row')?.textContent.includes('整理论文实验数据')"),'新建任务未出现在工作台首页。');
  assert.equal(await evaluate("!!document.querySelector('.wb-start-panel')"),false);
  assert.equal(await evaluate("document.querySelectorAll('.wb-widget-shell').length"),1);
  await new Promise(resolve=>setTimeout(resolve,1700));
  await capture('dashboard-with-tasks-desktop');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until(()=>evaluate("document.documentElement.clientWidth<=390"),'移动端视口未应用。');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.wb-smart-grid')).gridTemplateColumns.split(' ').length"),1);
  assert.ok(await evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")<=3,'移动端首页出现水平溢出。');
  await capture('dashboard-with-tasks-mobile');
  console.log('Browser dashboard verification passed: concise empty state, task creation, customization, persistence, drag reorder and responsive view.');
} finally {
  try{ws?.close();}catch{}
  chromeProcess?.kill();
  app.kill();
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
