import { db } from '@/lib/db';
import { NextResponse } from 'next/server';
import { z } from 'zod';
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ name: z.string().trim().min(1).max(100).optional(), description: z.string().max(500).nullable().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).refine(v => Object.keys(v).length > 0);
export async function PATCH(req: Request, { params }: Ctx) {
 const { id } = await params; const input = schema.safeParse(await req.json().catch(() => null));
 if (!input.success) return NextResponse.json({ error: '项目内容无效' }, { status: 400 });
 if (!await db.project.findUnique({ where: { id } })) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
 return NextResponse.json(await db.project.update({ where: { id }, data: input.data }));
}
export async function DELETE(_req: Request, { params }: Ctx) {
 const { id } = await params;
 if (!await db.project.findUnique({ where: { id } })) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
 await db.project.delete({ where: { id } }); return new Response(null, { status: 204 });
}

