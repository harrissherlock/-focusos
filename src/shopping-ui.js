import { categoryPaths,categoryOf,categoryMatches,categoryGroups,labels } from './domain.js';
import { shoppingCounts } from './shopping.js';

const esc = value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const button = (label,action,id='',cls='text-button')=>'<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
const option=(id,title,value)=>'<option value="'+esc(id)+'" '+(id===value?'selected':'')+'>'+esc(title)+'</option>';
const categoryHue=(settings,category)=>{
  const root=category.split('/')[0], custom=settings?.taskCategoryColors||{},parts=category.split('/');
  for(let i=parts.length;i>=1;i--){const c=custom[parts.slice(0,i).join('/')];if(/^#[a-f0-9]{6}$/i.test(c||''))return c;}
  return ({生活:'#609675',科研:'#577fad',工作:'#8c70a8',学习:'#a88b50',其他:'#a07077'})[root]||'#879099';
};

export function shoppingFormHtml(state,item={}) {
  const paths=categoryPaths(state).filter(x=>x!=='未分类');
  const linked=state.entities.filter(e=>!e.archived||e.id===item.entityId);
  return `<label>物品名称<input type="text" name="title" maxlength="200" required value="${esc(item.title||'')}"></label>
    <div class="category-editor-fields"><label>分类<select data-category-picker aria-label="分类">
      ${option('','请选择分类（可留空）',!item.category||paths.includes(item.category)?item.category||'':'')}
      ${paths.map(path=>option(path,path.replaceAll('/',' / '),item.category||'')).join('')}
      ${option('__custom__','＋ 新建分类',item.category&&!paths.includes(item.category)?'__custom__':'')}</select></label>
      <label class="category-custom-field" ${item.category&&!paths.includes(item.category)?'':'hidden'}>新分类名称
        <input name="category" maxlength="120" value="${esc(item.category||'')}" placeholder="例如：科研/实验材料">
      </label></div>
    <div class="form-row"><label>数量<input type="number" name="quantity" min="0.001" max="10000000" step="0.001" value="${esc(item.quantity??1)}" required></label>
      <label>单位<input type="text" name="unit" list="shopping-units" maxlength="30" value="${esc(item.unit||'个')}" required>
      <datalist id="shopping-units">${['个','件','包','盒','瓶','袋','条','本','克','千克'].map(x=>'<option value="'+x+'"></option>').join('')}</datalist></label></div>
    <label>关联项目或任务（可选）<select name="entityId">${option('','暂不关联',item.entityId||'')}
      ${['project','month','week','day'].map(kind=>'<optgroup label="'+labels[kind]+'">'+
        linked.filter(e=>e.kind===kind).map(e=>option(e.id,e.title,item.entityId||'')).join('')+'</optgroup>').join('')}</select></label>
    <label>商品链接（可选）<input type="url" name="url" maxlength="2048" value="${esc(item.url||'')}" placeholder="https://"></label>
    <label>备注<textarea name="notes" maxlength="5000" rows="3">${esc(item.notes||'')}</textarea></label>`;
}

export function shoppingPageHtml(state,ui) {
  const all=state.shoppingItems||[],stats=shoppingCounts(all);
  const visible=all.filter(x=>(ui.status==='all'||(ui.status==='done')===x.done) &&
    (ui.category==='全部'||categoryMatches(categoryOf(state,x),ui.category)) &&
    (!ui.taskId||x.entityId===ui.taskId) &&
    (x.title+' '+x.notes).toLowerCase().includes(ui.search.toLowerCase()))
    .sort((a,b)=>Number(a.done)-Number(b.done)||b.createdAt.localeCompare(a.createdAt));
  const rows=state.settings?.shoppingView==='rows';
  function itemsHtml(items){
    return '<div class="'+(rows?'shopping-rows':'shopping-grid')+'">'+items.map(item=>{
      const cat=categoryOf(state,item),related=state.entities.find(e=>e.id===item.entityId);
      return `<article data-shopping-id="${esc(item.id)}" class="shopping-item ${item.done?'shopping-purchased':''}"
        style="--shopping-color:${categoryHue(state.settings,cat)}">
        <div class="shopping-item-main">
          ${ui.bulk?`<input type="checkbox" data-shopping-select="${esc(item.id)}" aria-label="选择 ${esc(item.title)}" ${ui.selected.has(item.id)?'checked':''}>`:
            `<input type="checkbox" data-shopping-done="${esc(item.id)}" aria-label="${esc(item.title)} ${item.done?'已购买':'待购买'}" ${item.done?'checked':''}>`}
          <div class="shopping-item-text">
            ${button(esc(item.title),'shopping-edit',item.id,'shopping-title')}
            <small>${esc(cat.replaceAll('/',' / '))} · ${esc(item.quantity)} ${esc(item.unit)}
              ${related?' · '+esc(labels[related.kind]+'：'+related.title):''}</small>
            ${item.notes?'<p>'+esc(item.notes)+'</p>':''}
            ${item.url?'<a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">商品链接</a>':''}
          </div>
        </div><div class="shopping-item-actions"><span class="badge">${item.done?'已购买':'待购买'}</span>
        ${related?button('查看关联任务','detail',related.id):button('整理为事项','shopping-convert',item.id)}
        ${button('编辑','shopping-edit',item.id)}${button('删除','shopping-delete',item.id,'text-button danger-button')}</div>
      </article>`;
    }).join('')+'</div>';
  }
  const body=ui.grouped?categoryGroups(state,visible).map(group=>`<section class="shopping-category-section"
    data-shopping-category="${esc(group.root)}" style="--shopping-color:${categoryHue(state.settings,group.root)}">
    <header class="shopping-category-heading"><h3>${esc(group.root)}</h3><small>${group.count} 项</small></header>
    ${group.sections.map(section=>`<div class="shopping-subcategory">
      ${section.path!==group.root?'<h4>'+esc(section.path.replaceAll('/',' / '))+'</h4>':''}
      ${itemsHtml(section.items)}</div>`).join('')}</section>`).join(''):itemsHtml(visible);
  return `<div class="page-heading"><div><h2>购物清单</h2><p>管理需要购买的物品并关联项目与任务</p></div>
    ${button('＋ 新增物品','shopping-new','','pill')}</div>
    <div class="shopping-stats" role="group" aria-label="购物数量统计">${[['all','总物品',stats.total],['open','待购买',stats.open],['done','已购买',stats.done]].map(([key,label,count])=>
      `<button type="button" data-action="shopping-status" data-id="${key}" aria-pressed="${ui.status===key}"><strong>${count}</strong><small>${label}</small></button>`).join('')}</div>
    <section class="panel shopping-controls"><label>搜索<input id="shopping-search" value="${esc(ui.search)}" placeholder="搜索物品名称或备注"></label>
    <div class="shopping-category-filter" role="group" aria-label="物品类别筛选">
      ${['全部',...categoryPaths(state)].map(cat=>button(esc(cat.replaceAll('/',' / ')),'shopping-category',cat,ui.category===cat?'pill':'text-button')).join('')}</div>
    ${ui.taskId?'<div>关联事项：'+esc(state.entities.find(e=>e.id===ui.taskId)?.title||'')+' '+button('清除关联筛选','shopping-task-clear')+'</div>':''}</section>
    <div class="shopping-toolbar">${button(ui.bulk?'结束批量操作':'批量操作','shopping-bulk-toggle')}
      ${button(ui.grouped?'按类别分组 ✓':'按类别分组','shopping-group-toggle')}
      <div class="shopping-layout-switch" role="group" aria-label="购物清单展示方式">
        <button type="button" data-action="shopping-view" data-id="cards" aria-label="图块展示" title="图块展示" aria-pressed="${!rows}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></button>
        <button type="button" data-action="shopping-view" data-id="rows" aria-label="列表展示" title="列表展示" aria-pressed="${rows}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M3 6h2M3 12h2M3 18h2"/></svg></button></div></div>
    ${ui.bulk?`<div class="panel shopping-bulk-actions"><label class="inline-check">
      <input type="checkbox" data-shopping-select-all ${visible.length&&visible.every(x=>ui.selected.has(x.id))?'checked':''}>全选当前结果</label>
      <span>已选择 ${visible.filter(x=>ui.selected.has(x.id)).length} 项</span>
      ${button('标记已购买','shopping-bulk-done')}${button('恢复待购买','shopping-bulk-open')}
      ${button('修改分类','shopping-bulk-category')}${button('批量删除','shopping-bulk-delete','','text-button danger-button')}</div>`:''}
    ${visible.length?body:'<div class="empty">当前筛选条件下没有购物物品。'+button('＋ 添加物品','shopping-new','','pill')+'</div>'}`;
}
export function shoppingRelatedHtml(state,owner,buttonFn=button){
  const rows=(state.shoppingItems||[]).filter(item=>item.entityId===owner.id);
  return `<section class="panel"><div class="panel-head"><h2>关联购物物品 · ${rows.length}</h2>
    ${buttonFn('＋ 添加物品','shopping-new',owner.id,'pill')}
    ${buttonFn('查看购物清单','shopping-related',owner.id)}</div>
    ${rows.map(row=>`<div class="reimbursement-related">${buttonFn(esc(row.title),'shopping-edit',row.id)}
      <small>${esc(row.quantity)} ${esc(row.unit)} · ${row.done?'已购买':'待购买'}</small></div>`).join('')||'<p class="section-copy">暂无关联购物物品。</p>'}</section>`;
}
