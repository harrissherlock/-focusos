import { db } from '@/lib/db';
import { NextResponse } from 'next/server';
import { z } from 'zod';
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ title: z.string().trim().min(1).max(160).optional(), description: z.string().max(500).nullable().optional(), progress: z.number().int().min(0).max(100).optional(), projectId: z.string().nullable().optional(), targetDate: z.string().datetime().nullable().optional() }).refine(v => Object.keys(v).length > 0);
export async function PATCH(req: Request, { params }: Ctx) {
 const { id } = await params; const input = schema.safeParse(await req.json().catch(() => null));
 if (!input.success) return NextResponse.json({ error: '目标内容无效' }, { status: 400 });
 if (!await db.goal.findUnique({ where: { id } })) return NextResponse.json({ error: '目标不存在' }, { status: 404 });
 const { targetDate, ...rest } = input.data;
 if (rest.projectId && !await db.project.findUnique({ where: { id: rest.projectId } })) return NextResponse.json({ error: '项目不存在' }, { status: 400 });
 return NextResponse.json(await db.goal.update({ where: { id }, data: { ...rest, ...(targetDate !== undefined ? { targetDate: targetDate ? new Date(targetDate) : null } : {}) } }));
}
export async function DELETE(_req: Request, { params }: Ctx) {
 const { id } = await params;
 if (!await db.goal.findUnique({ where: { id } })) return NextResponse.json({ error: '目标不存在' }, { status: 404 });
 await db.goal.delete({ where: { id } }); return new Response(null, { status: 204 });
}

