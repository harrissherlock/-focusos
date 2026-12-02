import test from 'node:test';
import assert from 'node:assert/strict';
import { readMarkdownDirectory,reconcileNotes,obsidianUri } from '../src/local.js';
import { markdown,safeUrl } from '../src/markdown.js';
function file(text){return {kind:'file',getFile:async()=>({size:text.length,lastModified:10,text:async()=>text})};}
function dir(entries){return {kind:'directory',async *entries(){yield* entries;}};}
test('local scan reads Markdown and skips hidden directories and project files',async()=>{let accessed=false;const root=dir([['.obsidian',dir([['config.md',file('hidden')]])],['notes',dir([['实验.md',file('# 结果')]])],['code.js',{kind:'file',getFile:async()=>{accessed=true;throw Error();}}]]);const r=await readMarkdownDirectory(root);assert.equal(r.files.length,1);assert.equal(r.files[0].path,'notes/实验.md');assert.equal(accessed,false);});
test('unique unchanged content preserves link on rename; ambiguous duplicates do not',()=>{const old=[{id:'n1',path:'a.md',hash:'h',vaultId:'v',body:'A'}];const moved=reconcileNotes(old,[{path:'b.md',hash:'h',body:'A'}],'v',()=> 'new');assert.equal(moved[0].id,'n1');let i=0;const ambiguous=reconcileNotes(old,[{path:'b.md',hash:'h'},{path:'c.md',hash:'h'}],'v',()=>`new${i++}`);assert.equal(ambiguous.find(n=>n.id==='n1').missing,true);});
test('editing note content at same path preserves note identity',()=>{const r=reconcileNotes([{id:'n',path:'a.md',hash:'old',vaultId:'v'}],[{path:'a.md',hash:'new',body:'changed'}],'v');assert.equal(r[0].id,'n');assert.equal(r[0].body,'changed');});
test('Obsidian URI encodes vault and complete relative path',()=>{const u=new URL(obsidianUri('研究 & 开发','实验/a #1.md'));assert.equal(u.searchParams.get('vault'),'研究 & 开发');assert.equal(u.searchParams.get('file'),'实验/a #1.md');});
test('Markdown preview escapes scripts and rejects active URL schemes',()=>{assert.equal(safeUrl('javascript:alert(1)'),'');const html=markdown('# 标题\n<script>alert(1)</script>\n[click](javascript:alert)\n- **完成**');assert.ok(!html.includes('<script>'));assert.ok(!html.includes('href="javascript:'));assert.ok(html.includes('<h1>标题</h1>'));assert.ok(html.includes('<strong>完成</strong>'));});
