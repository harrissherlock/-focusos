import { uid } from './domain.js';

const fields = ['objective','dataset','codeRef','parameters','results','conclusion'];
export const defaultExperimentTemplates = [
  {id:'standard',name:'通用科研实验',description:'适用于普通实验记录、实验结果及结论整理',
    defaults:{objective:'研究目标与假设：\n评价指标：',parameters:'实验环境：\n主要参数：',
      results:'主要结果：\n评价指标：',conclusion:'主要发现：\n后续改进：'},
    customFields:['实验负责人','备注']},
  {id:'model-training',name:'深度学习模型训练',description:'记录数据集、代码版本、训练配置和性能指标',
    defaults:{objective:'研究目标：\n比较方法：',dataset:'数据集名称与划分：',
      parameters:'模型结构：\n学习率：\n批次大小：\n训练轮次：\n随机种子：\n运行设备：',
      results:'准确率：\n精确率：\n召回率：\nF1：\n推理时间：',conclusion:'主要结论与误差分析：'},
    customFields:['训练日志位置','模型权重位置']},
  {id:'ablation',name:'消融实验',description:'对照完整模型与不同模块组合的性能',
    defaults:{objective:'需要验证的模块或机制：',parameters:'完整模型配置：\n消融设置：\n保持不变的条件：',
      results:'完整模型结果：\n移除模块 A：\n移除模块 B：\n各组差异：',
      conclusion:'各模块的作用及结果分析：'},customFields:['对照组设置','显著性分析']},
  {id:'dataset',name:'数据集构建与标注',description:'记录数据采集、标注规范、统计与质量检查',
    defaults:{objective:'数据集目标与用途：',dataset:'数据来源：\n样本数量：\n数据格式：',
      parameters:'采集设备：\n标注类别：\n标注流程：\n训练/验证/测试划分：',
      results:'数据量统计：\n标注一致性：\n质量检查：',conclusion:'数据局限与改进措施：'},
    customFields:['标注工具','标注质量检查方法']}
];
const validId = value=>typeof value==='string'&&/^[a-zA-Z0-9-]+$/.test(value);
export function validateTemplate(input) {
  if(!input||typeof input!=='object'||!validId(input.id)||typeof input.name!=='string'||
     !input.name.trim()||input.name.length>80||typeof input.description!=='string'||input.description.length>300)
    throw Error('实验模板名称或说明无效。');
  if(!input.defaults||typeof input.defaults!=='object'||Array.isArray(input.defaults)||
     Object.keys(input.defaults).some(k=>!fields.includes(k))||
     Object.values(input.defaults).some(v=>typeof v!=='string'||v.length>4000))
    throw Error('实验模板默认内容无效。');
  if(!Array.isArray(input.customFields)||input.customFields.length>12||
     input.customFields.some(x=>typeof x!=='string'||!x.trim()||x.length>60)||
     new Set(input.customFields).size!==input.customFields.length)
    throw Error('自定义字段最多 12 个，字段名不能重复。');
  return {...input,name:input.name.trim(),customFields:[...input.customFields]};
}
export function customExperimentTemplates(state) {
  return (state.experimentTemplates||[]).map(validateTemplate);
}
export function templateById(state,id) {
  return [...defaultExperimentTemplates,...customExperimentTemplates(state)].find(x=>x.id===id)||null;
}
export function saveCustomTemplate(state,values) {
  const existing=(state.experimentTemplates||[]).find(x=>x.id===values.id);
  const template=validateTemplate({...values,id:values.id||uid(),
    description:values.description||'',defaults:values.defaults||{},customFields:values.customFields||[]});
  if(defaultExperimentTemplates.some(x=>x.id===template.id))throw Error('不能修改内置模板。');
  const list=state.experimentTemplates||[];
  return {...state,experimentTemplates:existing?list.map(x=>x.id===template.id?template:x):[...list,template]};
}
export function deleteCustomTemplate(state,id) {
  const list=state.experimentTemplates||[];
  if(!list.some(x=>x.id===id))throw Error('自定义模板不存在。');
  return {...state,experimentTemplates:list.filter(x=>x.id!==id)};
}
export function experimentFromTemplate(template) {
  if(!template)return {templateId:'',extraFields:[]};
  return {templateId:template.id,...structuredClone(template.defaults),
    extraFields:template.customFields.map((label,index)=>({id:'custom-'+index,label,value:''}))};
}
