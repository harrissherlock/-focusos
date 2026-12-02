import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run=promisify(execFile);
let localAuth={at:0,token:''};
const gitHubApi='https://api.github.com';
const timeRange=/^\d{4}-\d{2}-\d{2}$/;
const validRepo=/^[a-zA-Z0-9-]{1,39}\/[-.a-zA-Z0-9_]{1,100}$/;
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function localGithubToken() {
  if(Date.now()-localAuth.at<30000)return localAuth.token;
  let token=process.env.GITHUB_TOKEN||process.env.GH_TOKEN||'';
  if(!token)try {
    const r=await run('gh',['auth','token'],{timeout:3500,maxBuffer:2048,windowsHide:true});
    token=r.stdout.trim();
  }catch {}
  localAuth={at:Date.now(),token:token.trim()};
  return localAuth.token;
}
async function requestGithub(path,token,fetchImpl) {
  const response=await fetchImpl(gitHubApi+path,{
    headers:{Accept:'application/vnd.github+json','User-Agent':'FocusOS-SoftwareHistory',
      'X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})},
    signal:AbortSignal.timeout(14000),redirect:'error'
  });
  if(!response.ok){
    const e=new Error(response.status===401||response.status===403?'GitHub 访问权限不足或请求次数已达到限制。':
      response.status===404?'无法读取 GitHub 仓库。请检查仓库名称及访问权限。':'GitHub 服务暂时无法返回开发记录。');
    e.status=response.status;throw e;
  }
  return response.json();
}
async function readCommitPages(prefix,params,token,fetchImpl) {
  const rows=[];
  let limited=false;
  for(let page=1;page<=3;page++) {
    params.set('page',String(page));
    const current=await requestGithub(prefix+'/commits?'+params,token,fetchImpl);
    if(!Array.isArray(current))throw Error('GitHub 返回的提交记录格式无效。');
    rows.push(...current);
    if(current.length<100)break;
    if(page===3)limited=true;
  }
  return {rows,limited};
}
export async function softwareGithubRequest(request,{direct=false,tokenProvider=localGithubToken,
  fetchImpl=fetch}={}) {
  if(request.method!=='GET')return reply({error:'仅支持读取 GitHub 开发历史。'},405);
  const url=new URL(request.url),p=url.searchParams;
  const repo=String(p.get('repo')||'').trim(),branch=String(p.get('branch')||'main').trim();
  const from=String(p.get('from')||''),to=String(p.get('to')||'');
  if(!validRepo.test(repo)||repo.split('/').some(x=>x==='.'||x==='..')||
    !branch||branch.length>150||/[^\x21-\x7e]/.test(branch)||
    !timeRange.test(from)||!timeRange.test(to)||from>to||
    Date.parse(from+'T12:00:00Z')>Date.parse(to+'T12:00:00Z')||
    (Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))>366*86400000)
    return reply({error:'请提供有效的 GitHub 仓库、分支和不超过一年的日期范围。'},400);
  const allowedAuth=direct&&
    (!request.headers.get('origin')||request.headers.get('origin')===url.origin)&&
    ['same-origin',null].includes(request.headers.get('sec-fetch-site'));
  const token=allowedAuth?await tokenProvider():'';
  const prefix='/repos/'+repo;
  const commits=new URLSearchParams({sha:branch,since:from+'T00:00:00Z',
    until:to+'T23:59:59Z',per_page:'100'});
  const runs=new URLSearchParams({branch,per_page:'50'});
  const pulls=new URLSearchParams({state:'all',sort:'updated',direction:'desc',per_page:'50'});
  const results=await Promise.allSettled([
    readCommitPages(prefix,commits,token,fetchImpl),
    requestGithub(prefix+'/actions/runs?'+runs,token,fetchImpl),
    requestGithub(prefix+'/pulls?'+pulls,token,fetchImpl)
  ]);
  if(results[0].status==='rejected'){
    const e=results[0].reason;
    return reply({error:e.status===404&&!token
      ?'无法读取仓库。对于私有仓库，请在运行 FocusOS 的电脑上通过 gh auth login 登录 GitHub，或在本地服务环境中设置 GITHUB_TOKEN。'
      :e.message||'获取 GitHub 提交失败。'},e.status===404?404:502);
  }
  const inRange=stamp=>typeof stamp==='string'&&stamp.slice(0,10)>=from&&stamp.slice(0,10)<=to;
  const entries=results[0].value.rows;
  const data=results[1].status==='fulfilled'?results[1].value:{};
  const pr=results[2].status==='fulfilled'?results[2].value:[];
  const warnings=[];
  if(results[0].value.limited)warnings.push('提交记录较多，目前最多显示最近 300 条。');
  if(results[1].status==='rejected')warnings.push('暂时无法读取 GitHub Actions 结果。');
  if(results[2].status==='rejected')warnings.push('暂时无法读取 Pull Request 记录。');
  const history={
    repository:repo,branch,from,to,fetchedAt:new Date().toISOString(),
    commits:entries.map(item=>({
      sha:item.sha,date:item.commit?.committer?.date||item.commit?.author?.date||'',
      message:String(item.commit?.message||'').split('\n')[0].slice(0,500),
      url:item.html_url||'',
      author:item.author?.login||item.commit?.author?.name||''
    })).filter(item=>inRange(item.date)).slice(0,300),
    runs:(Array.isArray(data.workflow_runs)?data.workflow_runs:[]).filter(item=>inRange(item.created_at))
      .map(item=>({id:item.id,date:item.created_at,name:item.name||'自动化测试',
        status:item.status,conclusion:item.conclusion,url:item.html_url||'',sha:item.head_sha||''})).slice(0,50),
    pulls:(Array.isArray(pr)?pr:[]).filter(item=>inRange(item.merged_at||item.closed_at||item.created_at))
      .map(item=>({number:item.number,title:item.title||'',date:item.merged_at||item.closed_at||item.created_at,
        state:item.merged_at?'merged':item.state,url:item.html_url||'',sha:item.merge_commit_sha||''})).slice(0,50),
    warnings
  };
  return reply(history);
}
