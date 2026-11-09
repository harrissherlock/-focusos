import { db } from '@/lib/db';
import { NextResponse } from 'next/server';
import { z } from 'zod';
const schema = z.object({ name: z.string().trim().min(1).max(100), description: z.string().max(500).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#7c6ee6') });
export async function GET() { return NextResponse.json(await db.project.findMany({ include: { tasks: { select: { id: true, status: true } }, goals: { select: { id: true } } }, orderBy: { createdAt: 'desc' } })); }
export async function POST(req: Request) {
 const input = schema.safeParse(await req.json().catch(() => null));
 if (!input.success) return NextResponse.json({ error: '项目名称或颜色无效' }, { status: 400 });
 return NextResponse.json(await db.project.create({ data: input.data }), { status: 201 });
}

