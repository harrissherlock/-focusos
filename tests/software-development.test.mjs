import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,saveBoardTask,moveToTrash,restoreRecord,validateState} from '../src/domain.js';
import {ensureFocusOSSoftware,saveSoftwareProject,saveSoftwareFeature,saveSoftwareSummary,
  softwareCounts,softwareOverview,deleteSoftwareFeature,reconcileSoftwareReferences}
  from '../src/software-development.js';
import {syncSnapshot,checkSyncSnapshot,applySyncSnapshot} from '../src/workspace-sync.js';
import {githubTimeline,githubHistorySummary} from '../src/software-history.js';
import {softwareGithubRequest} from '../server/software-github.js';

const at='2026-12-02T10:00:00.000Z';
test('FocusOS is included once with the actual GitHub branch and development requirements',()=>{
  const state=ensureFocusOSSoftware(emptyState(),at);
  assert.equal(state.softwareProjects.length,1);
  const project=state.softwareProjects[0];
  assert.equal(project.title,'FocusOS');
  assert.equal(project.repository,'harrissherlock/-focusos');
  assert.equal(project.branch,'snapshot/focusos-2026-11-local-first');
  assert.equal(project.features.length,8);
  assert.deepEqual(softwareCounts(project),{todo:0,doing:0,done:8});
  assert.equal(ensureFocusOSSoftware(state,at),state);
  assert.equal(validateState(structuredClone(state)).softwareProjects.length,1);
});
test('FocusOS initialization respects existing custom software and previously deleted software',()=>{
  let state=emptyState();
  state=saveSoftwareProject(state,{id:'my-focusos',title:'FocusOS',description:'自定义说明',
    repository:'',status:'paused'},at);
  assert.equal(ensureFocusOSSoftware(state,at),state);
  assert.equal(state.softwareProjects[0].status,'paused');
  let fresh=ensureFocusOSSoftware(emptyState(),at);
  fresh=moveToTrash(fresh,'softwareProjects',['software-focusos']);
  assert.equal(fresh.softwareProjects.length,0);
  assert.equal(ensureFocusOSSoftware(fresh,at),fresh);
  fresh=restoreRecord(fresh,'softwareProjects:software-focusos');
  assert.equal(fresh.softwareProjects.length,1);
});
test('software requirements support statuses, task relations, editing and deletion',()=>{
  let state=emptyState();
  upsert(state,{id:'p',kind:'project',title:'科研系统'},'2026-12-02');
  upsert(state,{id:'d',kind:'day',title:'开发模块',period:'2026-12-02',projectId:'p'},'2026-12-02');
  state=saveBoardTask(state,{id:'b',title:'实现测试',dailyTaskId:'d',period:'2026-12-02'},'2026-12-02');
  state=saveSoftwareProject(state,{id:'s',title:'实验软件',projectId:'p',
    repository:'https://github.com/team/research.git',branch:'dev'},at);
  state=saveSoftwareFeature(state,'s',{id:'feature',title:'实验统计',status:'todo',
    taskRef:'entity:d',commits:['aabbccd'],priority:'重要'},at);
  state=saveSoftwareFeature(state,'s',{id:'feature',status:'doing',
    taskRef:'board:b',description:'补充模型评估'},at);
  assert.equal(state.softwareProjects[0].features[0].taskRef,'board:b');
  assert.equal(state.softwareProjects[0].features[0].status,'doing');
  assert.equal(state.softwareProjects[0].repository,'team/research');
  assert.throws(()=>saveSoftwareFeature(state,'s',{id:'bad',title:'无效',
    taskRef:'entity:missing'},at),/关联任务/);
  assert.equal(validateState(state).softwareProjects.length,1);
  state=deleteSoftwareFeature(state,'s','feature',at);
  assert.equal(state.softwareProjects[0].features.length,0);
});
test('changing task and project associations removes only invalid software references',()=>{
  let state=emptyState();
  upsert(state,{id:'p',kind:'project',title:'原项目'},'2026-12-02');
  upsert(state,{id:'d',kind:'day',title:'当前任务',period:'2026-12-02',projectId:'p'},'2026-12-02');
  state=saveSoftwareProject(state,{id:'s',title:'科研软件',projectId:'p'},at);
  state=saveSoftwareFeature(state,'s',{id:'f',title:'研发任务',taskRef:'entity:d'},at);
  state=moveToTrash(state,'entities',['d']);
  assert.equal(state.softwareProjects[0].features[0].taskRef,'');
  state=moveToTrash(state,'entities',['p']);
  assert.equal(state.softwareProjects[0].projectId,'');
  assert.equal(validateState(state).softwareProjects.length,1);
});
test('saved summaries and feature records synchronize between devices',()=>{
  let state=ensureFocusOSSoftware(emptyState(),at);
  const p=state.softwareProjects[0];
  state=saveSoftwareSummary(state,p.id,{from:'2026-12-01',to:'2026-12-02',
    text:'完成了项目管理功能'},at);
  const data=syncSnapshot(state);
  assert.equal(data.softwareProjects.length,1);
  assert.equal(data.softwareProjects[0].summaries.length,1);
  const restored=applySyncSnapshot(state,checkSyncSnapshot(data));
  assert.equal(restored.softwareProjects[0].repository,'harrissherlock/-focusos');
  const second=applySyncSnapshot(emptyState(),checkSyncSnapshot(data));
  assert.equal(second.softwareProjects[0].repository,'harrissherlock/-focusos');
  assert.equal(second.softwareProjects[0].features.length,8);
});
test('GitHub timeline and written summary organize commits, reviews and tests',()=>{
  const data={from:'2026-12-01',to:'2026-12-02',commits:[
    {sha:'aabbccdd',date:'2026-12-02T09:00:00Z',message:'Added overview cards',
      url:'https://github.com/team/repo/commit/aabbccdd'}],
    pulls:[{date:'2026-12-01T08:00:00Z',number:3,title:'Test task views',state:'merged',
      url:'https://github.com/team/repo/pull/3'}],
    runs:[{date:'2026-12-02T10:00:00Z',name:'CI',conclusion:'success',
      url:'https://github.com/team/repo/actions/runs/42'}],warnings:[]};
  const timeline=githubTimeline(data);
  assert.deepEqual(timeline.map(x=>x.type),['test','commit','pull']);
  assert.match(githubHistorySummary(data),/Added overview cards/);
  assert.match(githubHistorySummary(data),/通过 1 次/);
});
test('private GitHub API uses local authentication but never exposes tokens',async()=>{
  const calls=[];
  const fetchImpl=async (url,opt)=>{
    calls.push({url,header:opt.headers.Authorization});
    if(url.includes('/commits?'))return Response.json([{sha:'abcdef0123456789',
      commit:{committer:{date:'2026-12-02T02:00:00Z'},message:'Implement module'},
      html_url:'https://github.com/harrissherlock/-focusos/commit/abcdef0123456789'}]);
    if(url.includes('/actions/runs?'))return Response.json({workflow_runs:[]});
    return Response.json([]);
  };
  const url='http://127.0.0.1:5173/api/software-github?repo=harrissherlock%2F-focusos&'+
    'branch=snapshot%2Ffocusos-2026-11-local-first&from=2026-12-01&to=2026-12-02';
  const req=new Request(url,{headers:{origin:'http://127.0.0.1:5173','sec-fetch-site':'same-origin'}});
  const response=await softwareGithubRequest(req,{direct:true,tokenProvider:async()=>'test-access-token',
    fetchImpl});
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.commits.length,1);
  assert.equal(calls.length,3);
  assert.ok(calls.every(x=>x.header==='Bearer test-access-token'));
  assert.doesNotMatch(JSON.stringify(body),/test-access-token/);
  const publicResponse=await softwareGithubRequest(req,{direct:false,
    tokenProvider:async()=>{throw Error('Token must not be read');},fetchImpl});
  assert.equal(publicResponse.status,200);
  assert.ok(calls.slice(-3).every(x=>x.header===undefined));
});
test('GitHub API validates repository and date ranges',async()=>{
  const f=()=>{throw Error('Network should not be requested');};
  const root='http://localhost:5173/api/software-github?';
  for(const suffix of [
    'repo=../../admin&branch=main&from=2026-12-01&to=2026-12-02',
    'repo=a%2Fb&branch=main&from=2026-12-05&to=2026-12-02',
    'repo=a%2Fb&branch=main&from=2024-01-01&to=2026-12-02'
  ]){
    const result=await softwareGithubRequest(new Request(root+suffix),{fetchImpl:f});
    assert.equal(result.status,400);
  }
});

test('software project data excludes old local-directory metadata',()=>{
  let state=ensureFocusOSSoftware(emptyState(),at);
  const project=state.softwareProjects[0];
  state.softwareProjects[0]={...project,folderName:'旧项目目录',folderPath:'C:/private/software'};
  state=validateState(state);
  assert.equal(Object.hasOwn(state.softwareProjects[0],'folderName'),false);
  assert.equal(Object.hasOwn(state.softwareProjects[0],'folderPath'),false);
  state=moveToTrash(state,'softwareProjects',[project.id]);
  state.trash[0].record.folderName='旧目录';
  state.trash[0].record.folderPath='C:/private/software';
  const snapshot=syncSnapshot(state);
  assert.equal(Object.hasOwn(snapshot.trash[0].record,'folderPath'),false);
  assert.equal(Object.hasOwn(snapshot.trash[0].record,'folderName'),false);
});

test('GitHub history includes additional commit pages for active software projects',async()=>{
  const seen=[];
  const fake=async url=>{
    seen.push(url);
    if(url.includes('/commits?')){
      const page=Number(new URL(url).searchParams.get('page')||1);
      return Response.json(Array.from({length:page===1?100:12},(_,index)=>({
        sha:String(page)+'a'.repeat(38)+String(index%10),
        commit:{committer:{date:'2026-12-02T04:00:00Z'},message:'提交 '+(page*100+index)},
        html_url:'https://github.com/team/project/commit/'+page
      })));
    }
    return Response.json(url.includes('/actions/runs?')?{workflow_runs:[]}:[]);
  };
  const req=new Request('http://localhost:3000/api/software-github?repo=team%2Fproject&branch=main&from=2026-12-01&to=2026-12-02');
  const result=await softwareGithubRequest(req,{direct:false,fetchImpl:fake});
  assert.equal(result.status,200);
  const history=await result.json();
  assert.equal(history.commits.length,112);
  assert.equal(seen.filter(x=>x.includes('/commits?')).length,2);
  assert.equal(history.warnings.length,0);
});
test('software timeline identifies the upper limit for unusually long Git histories',async()=>{
  const fake=async url=>Response.json(url.includes('/commits?')?
    Array.from({length:100},(_,i)=>({sha:'a'.repeat(39)+String(i%10),
      commit:{committer:{date:'2026-12-02T04:00:00Z'},message:'提交'+i}})):
    url.includes('/actions/runs?')?{workflow_runs:[]}:[]);
  const req=new Request('http://localhost:3000/api/software-github?repo=team%2Fproject&branch=main&from=2026-12-01&to=2026-12-02');
  const result=await softwareGithubRequest(req,{direct:false,fetchImpl:fake});
  const history=await result.json();
  assert.equal(history.commits.length,300);
  assert.ok(history.warnings.some(message=>message.includes('300')));
});
