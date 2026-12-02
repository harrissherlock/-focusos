import test from 'node:test';
import assert from 'node:assert/strict';
import {assistantRequest} from '../api/assistant.js';
import {assistantContext,assistantPage} from '../src/assistant.js';
import {emptyState,upsert} from '../src/domain.js';
const endpoint='http://localhost:3000/api/assistant';
const env={OPENAI_API_KEY:'test-only',FOCUSOS_AI_ACCESS_TOKEN:'test-access'};
const state=emptyState();
upsert(state,{id:'project-a',kind:'project',title:'Project'},'2026-11-22');
upsert(state,{id:'task-a',kind:'day',title:'Task',notes:'Check results',projectId:'project-a'},'2026-11-22');
const context=assistantContext(state,'operations','2026-11-22');

function request() {return new Request(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer test-access'},body:JSON.stringify({intent:'operations',provider:'openai',question:'Please prioritize Task',context})});}
const fetchAnswer=content=>async(_url,options)=> {
 const body=JSON.parse(options.body);
 assert.equal(body.response_format.type,'json_object');
 assert.match(body.messages[0].content,/用户确认/);
 return Response.json({choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}]});
};
test('AI operations exposes eligible ids and valid project ids',()=>{
 assert.deepEqual(context.items.map(x=>x.id),['task-a']);
 assert.deepEqual(context.projects.map(x=>x.id),['project-a']);
 assert.match(assistantPage(state,{scope:'day',date:'2026-11-22',intent:'operations',configuration:{providers:[{id:'openai',configured:true}],locked:false},provider:'openai',busy:false,error:'',result:null,question:'',token:''}),/批量修改建议/);
});
test('AI returns a proposal but does not alter task state',async()=>{
 const response=await assistantRequest(request(),{env,fetchProvider:fetchAnswer({operations:[{id:'task-a',action:'priority',value:'重要'},{id:'task-a',action:'project',value:'project-a'}]})});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.operations.length,2);
 assert.equal(state.entities.find(x=>x.id==='task-a').priority,'一般');
});
test('AI rejects missing targets and invalid change fields',async()=>{
 const invalid=[
  {operations:[{id:'missing',action:'priority',value:'重要'}]},
  {operations:[{id:'task-a',action:'delete'}]},
  {operations:[{id:'task-a',action:'project',value:'missing'}]},
  {operations:[{id:'task-a',action:'notes',value:'x'.repeat(3001)}]}
 ];
 for(const response of invalid){
   const result=await assistantRequest(request(),{env,fetchProvider:fetchAnswer(response)});
   assert.equal(result.status,502);
 }
});
