import { db } from '@/lib/db';
import { z } from 'zod';
import { NextResponse } from 'next/server';

export async function GET() {
  const tasks = await db.task.findMany({ orderBy: { createdAt: 'desc' } });
  return NextResponse.json(tasks);
}

const createTask = z.object({
  title: z.string().trim().min(1).max(200),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
});

export async function POST(req: Request) {
  const parsed = createTask.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: '请输入有效任务内容' }, { status: 400 });
  const task = await db.task.create({ data: parsed.data });
  return NextResponse.json(task, { status: 201 });
}
