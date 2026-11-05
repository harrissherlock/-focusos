'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard, Target, CalendarDays, ChartNoAxesCombined,
  CheckCircle2, Plus, Circle, Trash2, Pencil, Check, X, Sparkles,
  ArrowUpRight, ListTodo
} from 'lucide-react';

type Task = { id: string; title: string; status: string; priority: string };
type Filter = 'ALL' | 'TODO' | 'DONE';
const priorityLabel: Record<string, string> = { LOW: '低', MEDIUM: '中', HIGH: '高' };

export default function Home() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks', { cache: 'no-store' });
      if (!res.ok) throw new Error('无法读取任务');
      setTasks(await res.json());
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : '请求失败'); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function request(url: string, method: string, body?: object) {
    setBusy(true);
    try {
      const response = await fetch(url, {
        method, headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || '操作失败');
      }
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
      return false;
    } finally { setBusy(false); }
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim()) return;
    if (await request('/api/tasks', 'POST', { title: title.trim(), priority })) setTitle('');
  }
  const done = tasks.filter(t => t.status === 'DONE').length;
  const remaining = tasks.length - done;
  const completion = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const visibleTasks = tasks.filter(t => filter === 'ALL' || t.status === filter);

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="brandIcon">✳</span><span>FocusOS</span></div>
      <div className="sideLabel">工作空间</div>
      <div className="nav active"><LayoutDashboard size={18}/><span>总览</span></div>
      <div className="nav"><ListTodo size={18}/><span>任务清单</span></div>
      <div className="nav disabled"><Target size={18}/><span>目标与项目</span><small>即将推出</small></div>
      <div className="nav disabled"><CalendarDays size={18}/><span>日历</span><small>即将推出</small></div>
      <div className="nav disabled"><ChartNoAxesCombined size={18}/><span>数据分析</span><small>即将推出</small></div>
      <div className="sidefoot">个人工作空间 · v0.1</div>
    </aside>
    <main className="main">
      <header>
        <div><div className="eyebrow"><Sparkles size={13}/> YOUR PERSONAL WORKSPACE</div>
          <h1>让每一天，都更进一步。</h1>
          <p className="muted">专注重要的事情，持续记录自己的成长。</p></div>
        <div className="avatar" aria-label="个人工作台">F</div>
      </header>
      <section className="intro">
        <div><span className="introTag">今日聚焦 <ArrowUpRight size={15}/></span>
          <h2>从一件小事开始，积累看得见的进步。</h2>
          <p>安排任务，查看进度，把注意力留给真正重要的目标。</p></div>
        <div className="introArt"><span>{completion}%</span><small>当前完成率</small></div>
      </section>
      <div className="stats">
        <section className="stat"><div className="statHead">任务总数 <ListTodo size={19}/></div><strong>{tasks.length}</strong><small>所有已记录的任务</small></section>
        <section className="stat"><div className="statHead">待完成 <Circle size={19}/></div><strong>{remaining}</strong><small>选择下一件重要的事</small></section>
        <section className="stat"><div className="statHead">已完成 <CheckCircle2 size={19}/></div><strong>{done}</strong><small>每一次完成都值得记录</small></section>
      </div>
      <section className="panel">
        <div className="panelhead"><div><div className="eyebrow">YOUR TASKS</div><h2>任务清单</h2><p className="muted">轻松管理今天和未来的计划。</p></div><span className="progressText">{completion}% 已完成</span></div>
        <div className="progressTrack"><div style={{ width: completion + '%' }}/></div>
        <form onSubmit={add} className="taskform">
          <input aria-label="任务标题" value={title} onChange={e=>setTitle(e.target.value)} placeholder="添加一项新任务..." maxLength={200}/>
          <select aria-label="优先级" value={priority} onChange={e=>setPriority(e.target.value)}><option value="LOW">低优先级</option><option value="MEDIUM">中优先级</option><option value="HIGH">高优先级</option></select>
          <button disabled={busy || !title.trim()}><Plus size={17}/> 添加任务</button>
        </form>
        {error && <div role="alert" className="error">{error}</div>}
        <div className="filters">{(['ALL','TODO','DONE'] as const).map(f=><button key={f} type="button" className={filter===f?'selected':''} onClick={()=>setFilter(f)}>{f==='ALL'?'全部':f==='TODO'?'待完成':'已完成'}</button>)}</div>
        <div className="tasks">{visibleTasks.length===0?<div className="empty">这里还没有任务。写下你准备完成的第一件事吧。</div>:visibleTasks.map(t=>
          <div className={'task '+(t.status==='DONE'?'completed':'')} key={t.id}>
            <button title={t.status==='DONE'?'标记待完成':'标记已完成'} aria-label={t.status==='DONE'?'标记待完成':'标记已完成'} disabled={busy} className="iconButton tick" onClick={()=>void request('/api/tasks/'+t.id,'PATCH',{status:t.status==='DONE'?'TODO':'DONE'})}>{t.status==='DONE'?<CheckCircle2 size={21}/>:<Circle size={21}/>}</button>
            {editing===t.id ? <form className="editForm" onSubmit={async e=>{e.preventDefault();if(await request('/api/tasks/'+t.id,'PATCH',{title:draft}))setEditing(null);}}>
              <input aria-label="修改任务名称" value={draft} onChange={e=>setDraft(e.target.value)} maxLength={200} autoFocus/>
              <button disabled={busy || !draft.trim()} aria-label="保存"><Check size={17}/></button>
              <button type="button" aria-label="取消" onClick={()=>setEditing(null)}><X size={17}/></button>
            </form> : <span className="taskTitle">{t.title}</span>}
            <span className={'priority '+t.priority.toLowerCase()}>{priorityLabel[t.priority]||t.priority}</span>
            {editing!==t.id && <button disabled={busy} className="iconButton" title="编辑" aria-label="编辑" onClick={()=>{setEditing(t.id);setDraft(t.title);}}><Pencil size={16}/></button>}
            <button disabled={busy} className="iconButton" title="删除" aria-label="删除" onClick={()=>{if(window.confirm('确定删除这项任务吗？'))void request('/api/tasks/'+t.id,'DELETE');}}><Trash2 size={16}/></button>
          </div>)}</div>
      </section>
      <footer>FocusOS · Build your days with intention</footer>
    </main>
  </div>;
}
