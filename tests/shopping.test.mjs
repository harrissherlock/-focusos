import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,validateState,moveToTrash,restoreRecord,categoryPaths} from '../src/domain.js';
import {saveShoppingItem,setShoppingPurchased,changeShoppingCategory,shoppingCounts} from '../src/shopping.js';
import {shoppingFormHtml,shoppingPageHtml,shoppingRelatedHtml} from '../src/shopping-ui.js';
import {syncSnapshot,checkSyncSnapshot,applySyncSnapshot,mergeSyncSnapshots} from '../src/workspace-sync.js';

const date='2026-12-06',now='2026-12-06T06:00:00.000Z';
function fixture(){
  const s=emptyState();
  upsert(s,{id:'project-one',kind:'project',title:'科研项目'},date);
  upsert(s,{id:'day-one',kind:'day',title:'整理实验',projectId:'project-one',period:date},date);
  return s;
}
test('shopping records can be added, edited and linked to tasks',()=>{
  let s=fixture();
  s=saveShoppingItem(s,{id:'shop-one',title:'移动硬盘',category:'科研/电子设备',quantity:'2',unit:'个',
    notes:'2TB',url:'https://example.com/product',entityId:'day-one'},now,date);
  const item=s.shoppingItems[0];
  assert.equal(item.quantity,2);
  assert.equal(item.entityId,'day-one');
  assert.ok(categoryPaths(s).includes('科研/电子设备'));
  assert.equal(validateState(s).shoppingItems.length,1);
  s=saveShoppingItem(s,{id:'shop-one',title:'固态硬盘'},now,date);
  assert.equal(s.shoppingItems.length,1);
  assert.equal(s.shoppingItems[0].title,'固态硬盘');
  assert.equal(s.shoppingItems[0].url,'https://example.com/product');
  assert.equal(shoppingRelatedHtml(s,s.entities.find(x=>x.id==='day-one')).includes('固态硬盘'),true);
});
test('purchasing and restoring shopping items updates counts and dates',()=>{
  let s=saveShoppingItem(fixture(),{id:'shop-one',title:'洗衣液',quantity:1,unit:'瓶'},now,date);
  assert.deepEqual(shoppingCounts(s.shoppingItems),{total:1,done:0,open:1});
  s=setShoppingPurchased(s,['shop-one'],true,date,now);
  assert.deepEqual(shoppingCounts(s.shoppingItems),{total:1,done:1,open:0});
  assert.equal(s.shoppingItems[0].purchasedAt,date);
  s=setShoppingPurchased(s,['shop-one'],false,date,now);
  assert.equal(s.shoppingItems[0].purchasedAt,'');
  assert.equal(s.shoppingItems[0].done,false);
  assert.equal(validateState(s).shoppingItems.length,1);
});
test('batch shopping operations, category colors and filters',()=>{
  let s=fixture();
  s=saveShoppingItem(s,{id:'shop-one',title:'移动硬盘',category:'科研',entityId:'day-one'},now,date);
  s=saveShoppingItem(s,{id:'shop-two',title:'抽纸',category:'生活'},now,date);
  s=changeShoppingCategory(s,['shop-two'],'科研/实验耗材',now);
  assert.ok(categoryPaths(s).includes('科研/实验耗材'));
  s=setShoppingPurchased(s,['shop-one','shop-two'],true,date,now);
  assert.equal(shoppingCounts(s.shoppingItems).done,2);
  const html=shoppingPageHtml(s,{status:'done',category:'科研',search:'',grouped:true,taskId:'',bulk:false,selected:new Set()});
  assert.ok(html.includes('shopping-category-section'));
  assert.ok(html.includes('移动硬盘'));
  assert.ok(html.includes('抽纸'));
  assert.ok(html.includes('--shopping-color:'));
  assert.ok(html.includes('shopping-layout-switch'));
  const limited=shoppingPageHtml(s,{status:'done',category:'科研',search:'',grouped:false,taskId:'day-one',bulk:false,selected:new Set()});
  assert.ok(limited.includes('移动硬盘'));
  assert.equal(limited.includes('data-shopping-id="shop-two"'),false);
  assert.ok(shoppingFormHtml(s).includes('name="entityId"'));
});
test('shopping deletion and task removal preserve valid data',()=>{
  let s=saveShoppingItem(fixture(),{id:'shop-one',title:'实验手套',entityId:'day-one'},now,date);
  s=moveToTrash(s,'shoppingItems',['shop-one']);
  assert.equal(s.shoppingItems.length,0);
  assert.ok(s.trash.some(x=>x.id==='shoppingItems:shop-one'));
  s=restoreRecord(s,'shoppingItems:shop-one');
  assert.equal(s.shoppingItems[0].entityId,'day-one');
  s=moveToTrash(s,'entities',['day-one']);
  assert.equal(s.shoppingItems[0].entityId,'');
  assert.equal(validateState(s).shoppingItems.length,1);
});
test('shopping item rejects invalid links, quantities and unsafe URLs',()=>{
  const s=fixture();
  assert.throws(()=>saveShoppingItem(s,{id:'bad',title:'坏的购买物品',entityId:'missing'},now,date),/购物/);
  assert.throws(()=>saveShoppingItem(s,{id:'bad',title:'坏的购买物品',quantity:0},now,date),/购物/);
  assert.throws(()=>saveShoppingItem(s,{id:'bad',title:'坏的购买物品',url:'javascript:alert(1)'},now,date),/购物/);
});

test('shopping items survive workspace synchronization and older snapshots',()=>{
  const source=saveShoppingItem(fixture(),{id:'shopping-sync',title:'实验材料',category:'科研/耗材',entityId:'day-one'},now,date);
  const outgoing=syncSnapshot(source);
  assert.equal(outgoing.shoppingItems.length,1);
  assert.equal(checkSyncSnapshot(outgoing).shoppingItems[0].title,'实验材料');
  const restored=applySyncSnapshot(fixture(),outgoing);
  assert.equal(restored.shoppingItems[0].entityId,'day-one');
  const old=structuredClone(outgoing);delete old.shoppingItems;
  assert.deepEqual(checkSyncSnapshot(old).shoppingItems,[]);
  const merged=mergeSyncSnapshots(old,outgoing,old);
  assert.equal(merged.structural,false);
  assert.equal(merged.snapshot.shoppingItems.length,1);
});
