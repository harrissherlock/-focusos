import { db } from '@/lib/db';
import { NextResponse } from 'next/server';
import { z } from 'zod';

type Context = { params: Promise<{ id: string }> };
const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  status: z.enum(['TODO', 'DONE']).optional(),
}).refine(v => Object.keys(v).length > 0);

export async function PATCH(req: Request, context: Context) {
  const { id } = await context.params;
  const parsed = updateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: '无效的任务更新内容' }, { status: 400 });
  const existing = await db.task.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: '任务不存在' }, { status: 404 });
  const data = { ...parsed.data, ...(parsed.data.status ? { completedAt: parsed.data.status === 'DONE' ? new Date() : null } : {}) };
  return NextResponse.json(await db.task.update({ where: { id }, data }));
}

export async function DELETE(_req: Request, context: Context) {
  const { id } = await context.params;
  const existing = await db.task.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: '任务不存在' }, { status: 404 });
  await db.task.delete({ where: { id } });
  return new Response(null, { status: 204 });
}

