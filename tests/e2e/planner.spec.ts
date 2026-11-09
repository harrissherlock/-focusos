import {test,expect} from '@playwright/test';
test('计划卡片、进度和便签保存',async({page,request},info)=>{
 const title='计划卡片验证 '+info.project.name;
 const created=await request.post('/api/tasks',{data:{title,priority:'HIGH',dueAt:new Date().toISOString()}});
 expect(created.status()).toBe(201);const task=await created.json();
 try{
 await page.goto('/');
 const card=page.locator('.plan-card').filter({hasText:title});await expect(card).toBeVisible();
 const upcoming=page.locator('.upcoming-card').filter({hasText:title});
 await upcoming.getByRole('button',{name:'增加进度'+title}).click();await expect(upcoming).toContainText('10%');
 await page.reload();await expect(page.locator('.upcoming-card').filter({hasText:title})).toContainText('10%');
 let prompts=0;page.on('dialog',dialog=>dialog.accept(++prompts===1?'验证便签':'记录今天的想法'));
 await page.getByRole('button',{name:'＋ 记录',exact:true}).click();
 await expect(page.locator('.note').filter({hasText:'验证便签'})).toContainText('记录今天的想法');
 await page.reload();await expect(page.locator('.note').filter({hasText:'验证便签'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }finally{await request.delete('/api/tasks/'+task.id);}
});
