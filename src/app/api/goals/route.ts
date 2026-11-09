import { db } from '@/lib/db';
import { NextResponse } from 'next/server';
import { z } from 'zod';
const schema = z.object({ title: z.string().trim().min(1).max(160), description: z.string().max(500).optional(), projectId: z.string().nullable().optional(), targetDate: z.string().datetime().nullable().optional() });
export async function GET() { return NextResponse.json(await db.goal.findMany({ include: { project: { select: { name: true, color: true } } }, orderBy: { createdAt: 'desc' } })); }
export async function POST(req: Request) {
 const input = schema.safeParse(await req.json().catch(() => null));
 if (!input.success) return NextResponse.json({ error: '目标内容无效' }, { status: 400 });
 const { targetDate, ...rest } = input.data;
 if (rest.projectId && !await db.project.findUnique({ where: { id: rest.projectId } })) return NextResponse.json({ error: '项目不存在' }, { status: 400 });
 return NextResponse.json(await db.goal.create({ data: { ...rest, targetDate: targetDate ? new Date(targetDate) : null } }), { status: 201 });
}

