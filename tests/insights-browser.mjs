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
  await send('Page.navigate',{url});
  await until(()=>evaluate("document.readyState==='complete'&&!!document.querySelector('[data-action=\"nav\"][data-id=\"insights\"]')"),'感悟模块未显示');
  await evaluate("document.querySelector('[data-action=\"nav\"][data-id=\"insights\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.insight-stats button').length"),4);
  await evaluate("document.querySelector('[data-action=\"insight-new\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'记录感悟');
  await evaluate("(()=>{const f=document.querySelector('#edit-form');f.elements.title.value='科研经验总结';f.elements.body.value='**实验设计**应提前明确评价指标';f.elements.date.value='2026-12-13';f.elements.tags.value='数据,实验';f.elements.important.value='important';const picker=f.querySelector('[data-category-picker]');picker.value='技术思考';picker.dispatchEvent(new Event('change',{bubbles:true}));f.requestSubmit();})()");
  const insightId=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(row=>row.title==='科研经验总结')?.id"),'感悟记录未保存');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(row=>row.id==="+JSON.stringify(insightId)+")?.category"),'技术思考');
  assert.equal(await evaluate("document.querySelector('.insight-card h3')?.textContent"),'科研经验总结');
  await evaluate("document.querySelector('[data-action=\"insight-metric\"][data-id=\"important\"]').click()");
  assert.equal(await evaluate("document.querySelectorAll('.insight-card').length"),1);
  await evaluate("document.querySelector('[data-action=\"insight-view\"][data-id=\"timeline\"]').click()");
  assert.ok(await evaluate("document.querySelector('.insight-timeline')!==null"));
  await evaluate("document.querySelector('[data-action=\"insight-view\"][data-id=\"rows\"]').click()");
  assert.ok(await evaluate("document.querySelector('.insight-list')!==null"));
  await evaluate("document.querySelector('#insight-category').value='技术思考';document.querySelector('#insight-category').dispatchEvent(new Event('change',{bubbles:true}))");
  assert.equal(await evaluate("document.querySelectorAll('.insight-card').length"),1);
  await evaluate("document.querySelector('[data-action=\"insight-convert-idea\"]').click()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).inspirations.some(row=>row.title==='科研经验总结')"),true);
  await evaluate("document.querySelector('[data-action=\"insight-convert-task\"]').click()");
  assert.equal(await evaluate("document.querySelector('#editor-title').textContent"),'将感悟整理为任务');
  await evaluate("document.querySelector('#edit-form select[name=\"kind\"]').value='day';document.querySelector('#edit-form').requestSubmit()");
  await until(()=>evaluate("!!document.querySelector('#edit-form input[name=\"insightId\"]')"),'转换任务编辑窗口未打开');
  assert.equal(await evaluate("document.querySelector('#edit-form input[name=\"title\"]').value"),'科研经验总结');
  assert.ok(await evaluate("document.querySelector('#edit-form textarea[name=\"notes\"]').value.includes('评价指标')"));
  await evaluate("document.querySelector('#edit-form').requestSubmit()");
  const created=await until(()=>evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(row=>row.id==="+JSON.stringify(insightId)+")?.convertedTaskId"),'感悟转换任务失败');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).entities.find(row=>row.id==="+JSON.stringify(created)+")?.kind"),'day');
  await evaluate("document.querySelector('[data-action=\"insight-edit\"]').click()");
  await evaluate("document.querySelector('#edit-form select[name=\"entityId\"]').value="+JSON.stringify(created)+";document.querySelector('#edit-form').requestSubmit()");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('focusos.v2')).insightEntries.find(row=>row.id==="+JSON.stringify(insightId)+")?.entityId"),created);
  await evaluate("document.querySelector('[data-action=\"detail\"][data-id="+JSON.stringify(created)+"]').click()");
  assert.ok(await evaluate("document.querySelector('[aria-label=\"关联感悟记录\"]')?.textContent.includes('科研经验总结')"));
  assert.ok(await evaluate("document.querySelector('[aria-label=\"关联感悟记录\"] [data-action=\"insight-edit\"]')!==null"));
  console.log('Insight browser verification passed: create, category, tags, importance, timeline, conversions and task linkage.');
} finally {
  try{ws?.close();}catch{}
  chromeProcess?.kill();
  app.kill();
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
