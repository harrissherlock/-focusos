const KEY = 'focusos-workspace-v1';
type RecordItem = { id: string; [key: string]: unknown };
type Store = Record<string, RecordItem[]>;
function initial(): Store {
 const today=new Date();today.setHours(12,0,0,0);
 const titles=['完成季度 OKR 复盘','运动 30min','完成英语精读 30min','阅读十页《认知觉醒》','整理会议纪要','调整客户邮件'];
 return {tasks:titles.map((title,i)=>({id:'plan-'+i,title,status:i===0?'DONE':'TODO',priority:['HIGH','MEDIUM','LOW'][i%3],dueAt:today.toISOString(),createdAt:today.toISOString(),projectId:null})),projects:[],goals:[]};
}
export function browserRequest(url:string,method='GET',body?:object): Response {
 const store:Store=JSON.parse(localStorage.getItem(KEY)||'null')||initial();
 const [, ,kind,id]=url.split('/');
 if(!['tasks','projects','goals'].includes(kind))return Response.json({error:'未知资源'},{status:404});
 let data:unknown;
 if(method==='GET')data=store[kind].map(item=>kind==='projects'?{...item,tasks:store.tasks.filter(t=>t.projectId===item.id),goals:store.goals.filter(t=>t.projectId===item.id)}:kind==='goals'?{...item,project:store.projects.find(p=>p.id===item.projectId)||null}:item);
 else if(method==='POST'){data={id:crypto.randomUUID(),createdAt:new Date().toISOString(),status:'TODO',progress:0,...body};store[kind].push(data as RecordItem);}
 else {const index=store[kind].findIndex(item=>item.id===id);if(index<0)return Response.json({error:'记录不存在'},{status:404});
 if(method==='DELETE'){store[kind].splice(index,1);if(kind==='projects')for(const child of [...store.tasks,...store.goals])if(child.projectId===id)child.projectId=null;}
 else {store[kind][index]={...store[kind][index],...body};data=store[kind][index];}}
 localStorage.setItem(KEY,JSON.stringify(store));
 return method==='DELETE'?new Response(null,{status:204}):Response.json(data,{status:method==='POST'?201:200});
}
export async function workspaceFetch(url:string,init?:RequestInit):Promise<Response>{
 if(process.env.NEXT_PUBLIC_STORAGE_MODE==='browser')return browserRequest(url,init?.method||'GET',init?.body?JSON.parse(String(init.body)):undefined);
 return fetch(url,init);
}
