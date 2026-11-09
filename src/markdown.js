export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function safeUrl(value) {
  try { const u = new URL(value); return ['https:', 'http:', 'mailto:'].includes(u.protocol) ? u.href : ''; } catch { return ''; }
}
function inline(text) {
  return escape(text).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, title, raw) => {
    const url = safeUrl(raw.replace(/&amp;/g, '&'));
    return url ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title;
  }).replace(/\[\[([^\]]+)\]\]/g, (_, target) => `<button class="wiki-link" data-wiki="${escape(target.split('|')[0])}">${target.split('|').at(-1)}</button>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
}
export function markdown(source) {
  const lines = String(source).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/);
  const out = []; let code = null, list = false;
  const endList = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of lines) {
    if (/^```/.test(line)) { endList(); if (code === null) code = []; else { out.push(`<pre><code>${escape(code.join('\n'))}</code></pre>`); code = null; } continue; }
    if (code !== null) { code.push(line); continue; }
    if (/^\s*[-*] /.test(line)) { if (!list) { list = true; out.push('<ul>'); } out.push(`<li>${inline(line.replace(/^\s*[-*] /, '').replace(/^\[ \] /, '☐ ').replace(/^\[x\] /i, '☑ '))}</li>`); continue; }
    endList();
    const heading = line.match(/^(#{1,6}) (.*)/);
    if (heading) out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    else if (line.startsWith('> ')) out.push(`<blockquote>${inline(line.slice(2))}</blockquote>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  endList(); if (code !== null) out.push(`<pre><code>${escape(code.join('\n'))}</code></pre>`);
  return out.join('');
}
