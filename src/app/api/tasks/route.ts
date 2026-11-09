import { db } from '@/lib/db';
import { z } from 'zod';
import { NextResponse } from 'next/server';
export async function GET() { return NextResponse.json(await db.task.findMany({ orderBy: { createdAt: 'desc' } })); }
const schema=z.object({ title:z.string().trim().min(1).max(200), priority:z.enum(['LOW','MEDIUM','HIGH']).default('MEDIUM'), dueAt:z.string().datetime().nullable().optional(), projectId:z.string().nullable().optional() });
export async function POST(req:Request){
 const input=schema.safeParse(await req.json().catch(()=>null));
 if(!input.success)return NextResponse.json({error:'任务内容无效'},{status:400});
 const {dueAt,...rest}=input.data;
 if(rest.projectId&&!await db.project.findUnique({where:{id:rest.projectId}}))return NextResponse.json({error:'关联项目不存在'},{status:400});
 return NextResponse.json(await db.task.create({data:{...rest,dueAt:dueAt?new Date(dueAt):null}}),{status:201});
}

