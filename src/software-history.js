export function githubTimeline(data) {
  const rows=[
    ...(data?.commits||[]).map(row=>({type:'commit',date:row.date,description:row.message,
      url:row.url,sha:row.sha,source:'Git 提交'})),
    ...(data?.pulls||[]).map(row=>({type:'pull',date:row.date,
      description:'#'+row.number+' '+row.title+'（'+(row.state==='merged'?'已合并':row.state==='open'?'进行中':'已关闭')+'）',
      url:row.url,sha:row.sha,source:'Pull Request'})),
    ...(data?.runs||[]).map(row=>({type:'test',date:row.date,
      description:row.name+' · '+(row.conclusion==='success'?'通过':row.conclusion==='failure'?'失败':
        row.status==='completed'?row.conclusion||'结束':'运行中'),url:row.url,sha:row.sha,source:'GitHub Actions'}))
  ];
  return rows.filter(row=>row.date&&!Number.isNaN(Date.parse(row.date)))
    .sort((a,b)=>b.date.localeCompare(a.date));
}
export function githubHistorySummary(data) {
  const commits=data?.commits||[],runs=data?.runs||[],pulls=data?.pulls||[];
  const successful=runs.filter(r=>r.conclusion==='success').length;
  const failed=runs.filter(r=>r.conclusion==='failure').length;
  const merged=pulls.filter(p=>p.state==='merged').length;
  const titles=[...new Set(commits.map(x=>x.message.trim()).filter(Boolean))];
  const summary=[
    (data?.from||'')+' 至 '+(data?.to||'')+'：'+commits.length+' 次 Git 提交，'+
      merged+' 项 Pull Request 已合并；GitHub Actions 通过 '+successful+
      ' 次，失败 '+failed+' 次。',
    commits.length? '主要开发内容：\n'+titles.slice(0,12).map(x=>'• '+x).join('\n'):
      '所选日期内没有读取到 Git 提交记录。',
    titles.length>12?'另有 '+(titles.length-12)+' 条提交，可在时间线中查看。':''
  ];
  if(data?.warnings?.length)summary.push('读取提示：'+data.warnings.join(' '));
  return summary.filter(Boolean).join('\n\n');
}
export function softwareRecentDevelopment(project,histories) {
  const history=histories.get(project.id);
  const events=githubTimeline(history?.data);
  return events[0]||null;
}
