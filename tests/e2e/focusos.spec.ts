import { test, expect } from '@playwright/test';

test('首页、导航及页面截图', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /你好，今天也要保持专注/ })).toBeVisible();
  await expect(page.getByText('任务总数')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('dashboard.png'), fullPage: true });
  await testInfo.attach('dashboard', { path: testInfo.outputPath('dashboard.png'), contentType: 'image/png' });

  for (const name of ['任务管理', '我的项目', '目标追踪', '日历计划', '数据统计']) {
    const navigation = page.getByRole('navigation').getByRole('button', { name });
    if (testInfo.project.name.startsWith('mobile')) {
      await page.getByRole('button', { name: '打开导航' }).click();
    }
    await navigation.click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath('insights.png'), fullPage: true });
  await testInfo.attach('insights', { path: testInfo.outputPath('insights.png'), contentType: 'image/png' });
});

test('任务创建、编辑、完成、搜索、刷新与删除', async ({ page }, testInfo) => {
  const title = '自动测试任务 ' + Date.now();
  const revised = title + ' 已修改';
  await page.goto('/');
  await page.getByRole('button', { name: '新建任务' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: '任务名称' }).fill(title);
  await dialog.getByRole('button', { name: '创建' }).click();
  await expect(dialog).toBeHidden();

  if (await page.getByRole('button', { name: '打开导航' }).isVisible()) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '任务管理' }).click();
  await page.getByRole('textbox', { name: '搜索任务' }).fill(title);
  const task = page.locator('.task-row').filter({ hasText: title });
  await expect(task).toHaveCount(1);
  await task.getByRole('button', { name: '编辑' }).click();
  await page.locator('.edit-inline input').fill(revised);
  await page.locator('.edit-inline').getByRole('button', { name: '保存' }).click();
  const editedTask = page.locator('.task-row').filter({ hasText: revised });
  await expect(editedTask).toBeVisible();

  await editedTask.getByRole('button', { name: '切换完成状态' }).click();
  await expect(editedTask).toHaveClass(/is-done/);
  await page.reload();
  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '任务管理' }).click();
  await page.getByRole('textbox', { name: '搜索任务' }).fill(revised);
  const persisted = page.locator('.task-row').filter({ hasText: revised });
  await expect(persisted).toHaveClass(/is-done/);
  page.once('dialog', dialog => dialog.accept());
  await persisted.getByRole('button', { name: '删除' }).click();
  await expect(persisted).toHaveCount(0);
});

test('项目与目标创建、进度更新及删除', async ({ page }, testInfo) => {
  const suffix = Date.now() + '-' + testInfo.project.name;
  const projectName = '自动测试项目 ' + suffix;
  const goalName = '自动测试目标 ' + suffix;
  await page.goto('/');
  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '我的项目' }).click();
  await page.getByRole('button', { name: '新建项目' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '项目名称' }).fill(projectName);
  await page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  const project = page.locator('.project-card').filter({ hasText: projectName });
  await expect(project).toBeVisible();

  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '目标追踪' }).click();
  await page.getByRole('button', { name: '新建目标' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '目标名称' }).fill(goalName);
  await page.getByRole('dialog').getByRole('combobox', { name: '关联项目' }).selectOption({ label: projectName });
  await page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  const goal = page.locator('.project-card').filter({ hasText: goalName });
  await expect(goal).toBeVisible();
  await expect(goal).toContainText(projectName);
  await goal.locator('input[type=range]').fill('50');
  const progressSaved = page.waitForResponse(r => r.url().includes('/api/goals/') && r.request().method() === 'PATCH' && r.ok());
  await goal.locator('input[type=range]').press('ArrowRight');
  await progressSaved;
  await expect(goal).toContainText('55%');
  await page.reload();
  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '目标追踪' }).click();
  await expect(page.locator('.project-card').filter({ hasText: goalName })).toContainText('55%');

  page.once('dialog', dialog => dialog.accept());
  await page.locator('.project-card').filter({ hasText: goalName }).getByRole('button', { name: '删除目标' }).click();
  await expect(page.locator('.project-card').filter({ hasText: goalName })).toHaveCount(0);
  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByRole('button', { name: '打开导航' }).click();
  }
  await page.getByRole('navigation').getByRole('button', { name: '我的项目' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.locator('.project-card').filter({ hasText: projectName }).getByRole('button', { name: '删除项目' }).click();
  await expect(page.locator('.project-card').filter({ hasText: projectName })).toHaveCount(0);
});
