import { test, expect } from '@playwright/test';

async function navigate(page: import('@playwright/test').Page, name: string, mobile: boolean) {
  if (mobile) await page.getByRole('button', { name: '打开导航' }).click();
  await page.getByRole('navigation').getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

test('页面导航及桌面和移动端截图', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /weiwei/ })).toBeVisible();
  await expect(page.getByRole('heading', {name: /今日计划 TODAY/})).toBeVisible();
  const dashboard = testInfo.outputPath('dashboard.png');
  await page.screenshot({ path: dashboard, fullPage: true });
  await testInfo.attach('dashboard', { path: dashboard, contentType: 'image/png' });

  for (const name of ['任务管理', '我的项目', '目标追踪', '日历计划', '数据统计']) {
    await navigate(page, name, testInfo.project.name.startsWith('mobile'));
  }
  const insights = testInfo.outputPath('insights.png');
  await page.screenshot({ path: insights, fullPage: true });
  await testInfo.attach('insights', { path: insights, contentType: 'image/png' });
});

test('任务接口与页面数据持久化', async ({ page, request }, testInfo) => {
  const title = '自动测试任务 ' + Date.now() + '-' + testInfo.project.name;
  const created = await request.post('/api/tasks', { data: { title, priority: 'HIGH' } });
  expect(created.status()).toBe(201);
  const task = await created.json();
  try {
    await page.goto('/');
    await navigate(page, '任务管理', testInfo.project.name.startsWith('mobile'));
    await page.getByRole('textbox', { name: '搜索任务' }).fill(title);
    await expect(page.locator('.task-row').filter({ hasText: title })).toHaveCount(1);

    const updated = await request.patch('/api/tasks/' + task.id, { data: { title: title + ' 已修改', status: 'DONE' } });
    expect(updated.ok()).toBeTruthy();
    await page.reload();
    await navigate(page, '任务管理', testInfo.project.name.startsWith('mobile'));
    await page.getByRole('textbox', { name: '搜索任务' }).fill(title);
    const row = page.locator('.task-row').filter({ hasText: title + ' 已修改' });
    await expect(row).toHaveClass(/is-done/);
  } finally {
    const deleted = await request.delete('/api/tasks/' + task.id);
    expect(deleted.status()).toBe(204);
  }
});

test('项目、目标及进度持久化', async ({ page, request }, testInfo) => {
  const suffix = Date.now() + '-' + testInfo.project.name;
  const projectName = '自动测试项目 ' + suffix;
  const goalName = '自动测试目标 ' + suffix;
  const createdProject = await request.post('/api/projects', { data: { name: projectName, color: '#8072d8' } });
  expect(createdProject.status()).toBe(201);
  const project = await createdProject.json();
  let goalId: string | undefined;
  try {
    const createdGoal = await request.post('/api/goals', { data: { title: goalName, projectId: project.id } });
    expect(createdGoal.status()).toBe(201);
    goalId = (await createdGoal.json()).id;
    const progress = await request.patch('/api/goals/' + goalId, { data: { progress: 55 } });
    expect(progress.ok()).toBeTruthy();

    await page.goto('/');
    await navigate(page, '我的项目', testInfo.project.name.startsWith('mobile'));
    await expect(page.locator('.project-card').filter({ hasText: projectName })).toBeVisible();
    await navigate(page, '目标追踪', testInfo.project.name.startsWith('mobile'));
    const goal = page.locator('.project-card').filter({ hasText: goalName });
    await expect(goal).toContainText(projectName);
    await expect(goal).toContainText('55%');
    await page.reload();
    await navigate(page, '目标追踪', testInfo.project.name.startsWith('mobile'));
    await expect(page.locator('.project-card').filter({ hasText: goalName })).toContainText('55%');
  } finally {
    if (goalId) expect((await request.delete('/api/goals/' + goalId)).status()).toBe(204);
    expect((await request.delete('/api/projects/' + project.id)).status()).toBe(204);
  }
});

