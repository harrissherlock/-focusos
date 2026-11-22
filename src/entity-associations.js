import {kinds,labels,projectOf} from './domain.js';

const steps=['project','month','week','day'];
const blank=()=>({project:'',month:'',week:'',day:''});
const byId=(state,id)=>state.entities.find(item=>item.id===id);
const visible=(item,currentTrail)=>!item.archived||Object.values(currentTrail).includes(item.id);

export function associationTrail(state,id=''){
 const trail=blank();
 const target=byId(state,id);
 if(!target)return trail;
 const visited=new Set();
 let cursor=target;
 while(cursor&&!visited.has(cursor.id)){
  visited.add(cursor.id);
  trail[cursor.kind]=cursor.id;
  const parent=byId(state,cursor.parentId);
  if(!parent||kinds.indexOf(parent.kind)!==kinds.indexOf(cursor.kind)-1)break;
  cursor=parent;
 }
 const project=projectOf(state,target);
 trail.project=project?.id||'';
 return trail;
}

export function associationOptions(state,selection=blank(),currentId=''){
 const projectId=selection.project||'';
 const currentTrail=associationTrail(state,currentId);
 const assigned=item=>(projectOf(state,item)?.id||'')===projectId;
 const parentIs=(item,kind)=>byId(state,item.parentId)?.kind===kind;
 const options={
  project:state.entities.filter(e=>e.kind==='project'&&visible(e,currentTrail)),
  month:state.entities.filter(e=>e.kind==='month'&&visible(e,currentTrail)&&assigned(e)),
  week:state.entities.filter(e=>e.kind==='week'&&visible(e,currentTrail)&&assigned(e)&&
   (selection.month?e.parentId===selection.month:!parentIs(e,'month'))),
  day:state.entities.filter(e=>e.kind==='day'&&visible(e,currentTrail)&&assigned(e)&&
   (selection.week?e.parentId===selection.week:!selection.month&&!parentIs(e,'week')))
 };
 for(const kind of steps)options[kind].sort((a,b)=>(a.title||'').localeCompare(b.title||'','zh-CN'));
 return options;
}

export function associationSelection(state,trail,level,id){
 if(!steps.includes(level))throw Error('关联层级无效');
 const old={...blank(),...trail};
 const next={...old};
 const index=steps.indexOf(level);
 for(const later of steps.slice(index+1))next[later]='';
 next[level]=id||'';
 if(id&&!associationOptions(state,old,id)[level].some(item=>item.id===id))
    throw Error('关联事项不在当前分类中');
 return next;
}
export function associationTarget(trail){
 return trail.day||trail.week||trail.month||trail.project||'';
}
export function associationBreadcrumb(state,id){
 const trail=associationTrail(state,id);
 return steps.filter(kind=>trail[kind]).map(kind=>{
  const item=byId(state,trail[kind]);
  return item?labels[kind]+' · '+item.title:'';
 }).filter(Boolean);
}
