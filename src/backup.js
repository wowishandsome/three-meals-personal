import core from './legacy/core.js'
import * as db from './db.js'
export const FORMAT='three-meals-personal-pwa'
const clone=x=>JSON.parse(JSON.stringify(x))
const baseById=new Map(core.foods.map(f=>[f.id,f]))
const names=['foods','records','settings','drafts']
const fail=m=>{throw Error(m)}
const integer=(n,min,max,label)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail(label+'无效');return n}
const text=(s,max,label)=>{if(typeof s!=='string'||!s.trim()||[...s].length>max||/[\u0000-\u001f\u007f]/.test(s))fail(label+'无效');return s}
function safeValue(value,depth=0){
  if(depth>10)fail('备份内容层级过多')
  if(value===null||typeof value==='boolean')return value
  if(typeof value==='number')return integer(value,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,'设置数值')
  if(typeof value==='string'){if(value.length>2000)fail('设置文字过长');return value}
  if(Array.isArray(value)){if(value.length>200)fail('设置内容过多');return value.map(v=>safeValue(v,depth+1))}
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>{
    if(['__proto__','prototype','constructor'].includes(k))fail('备份包含不支持的字段')
    return [text(k,100,'字段'),safeValue(v,depth+1)]
  }))
  fail('设置内容无效')
}
function food(input){
  if(!input||typeof input!=='object')fail('食物资料缺失')
  const id=text(input.id,100,'食物编号')
  if(!/^[a-zA-Z0-9_-]+$/.test(id))fail('食物编号无效')
  const unit=input.unit||'克',basis=input.basis||100
  if(!['克','片','个'].includes(unit)||(unit==='克'?basis!==100:basis!==2))fail('食物计量基准无效')
  const nutrients=Object.fromEntries(core.keys.map(k=>[k,integer(input.nutrients?.[k],0,10000,'营养含量')]))
  return {id,name:text(input.name,30,'食物名称'),nutrients,unit,basis,version:integer(input.version||1,1,1000000000,'食物版本'),custom:!baseById.has(id)||!!input.custom,image:baseById.get(id)?.image||'',deleted:input.deleted===true,...(Number.isSafeInteger(input.updatedAt)?{updatedAt:input.updatedAt}:{})}
}
function record(input){
  if(!input||typeof input!=='object')fail('记录无效')
  const date=core.pastDate(input.date),kind=input.kind
  const r={kind,date,revision:integer(input.revision||1,1,1000000000,'记录版本'),updatedAt:Number.isSafeInteger(input.updatedAt)?input.updatedAt:0}
  if(kind==='meal'){
    if(!core.meals.some(m=>m.id===input.meal)||!Array.isArray(input.items)||input.items.length>100)fail('餐饮记录无效')
    r.meal=input.meal;r.id='meal|'+date+'|'+r.meal
    const used=new Set()
    r.items=input.items.map(i=>{
      const f=food(i.food);if(used.has(f.id))fail('同一餐出现重复食物');used.add(f.id)
      return {food:f,weight:integer(i.weight,1,1000000,'食物数量')}
    })
    r.totals=core.total(r.items)
  }else if(kind==='target'){
    r.id='target|'+date;r.values=Object.fromEntries(core.keys.map(k=>[k,integer(input.values?.[k],0,1000000,'每日目标')]))
  }else if(kind==='workout'){
    if(![true,false,null].includes(input.trained))fail('健身状态无效')
    r.id='workout|'+date;r.trained=input.trained
  }else fail('不支持的记录类型')
  return r
}
function draft(input){
  const id=text(input.id,150,'草稿编号'),value=input.value
  if(!value||typeof value!=='object')fail('草稿无效')
  if(id.startsWith('meal|')){
    const [,date,meal]=id.split('|');core.pastDate(date)
    if(!core.meals.some(m=>m.id===meal)||!Array.isArray(value.rows)||value.rows.length>100)fail('餐饮草稿无效')
    return {id,value:{revision:integer(value.revision,0,1000000000,'草稿版本'),rows:value.rows.map(row=>({food:food(row.food),input:String(row.input).slice(0,30),useCurrentRatio:!!row.useCurrentRatio}))},updatedAt:input.updatedAt||0}
  }
  if(id!=='target'&&!/^food\|[a-zA-Z0-9_-]+$/.test(id))fail('不支持的草稿类型')
  return {id,value:safeValue(value),updatedAt:input.updatedAt||0}
}
function unique(rows,label){
  const used=new Set()
  for(const r of rows){if(used.has(r.id))fail(label+'中存在重复编号');used.add(r.id)}
  return rows
}
export function validateData(input){
  if(!input||typeof input!=='object')fail('备份内容缺失')
  for(const name of names)if(!Array.isArray(input[name])||input[name].length>100000)fail('备份中的'+name+'无效或过大')
  const result={
    foods:unique(input.foods.map(food),'食物库'),
    records:unique(input.records.map(record),'历史记录'),
    settings:unique(input.settings.map(s=>({id:text(s.id,100,'设置编号'),value:safeValue(s.value)})),'设置'),
    drafts:unique(input.drafts.map(draft),'草稿')
  }
  if(result.foods.length>5000)fail('食物数量超出支持范围')
  const active=result.foods.filter(f=>!f.deleted).map(f=>f.name.trim().toLowerCase())
  if(new Set(active).size!==active.length)fail('食物库中存在同名食物，请先核对')
  if(!result.settings.some(s=>s.id==='initialized'))result.settings.push({id:'initialized',value:true})
  return result
}
export async function checksum(data){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)))
  return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')
}
export async function createBackup(data){
  if(!data)data=await db.snapshot()
  return {format:FORMAT,version:1,appVersion:'2.0.0',exportedAt:new Date().toISOString(),data,checksum:await checksum(data)}
}
export async function parseImport(source,owner=''){
  if(typeof source!=='string'||source.length>25*1024*1024)fail('请选择不超过25MB的JSON备份')
  source=source.replace(/^\uFEFF/,'').trim()
  let input
  try{input=JSON.parse(source)}catch{
    try{input=source.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))}
    catch{fail('文件不是有效的JSON或JSONL，原记录未改变')}
  }
  if(input?.format===FORMAT){
    if(input.version!==1)fail('备份版本暂不支持，请使用对应版本程序')
    if(typeof input.checksum!=='string'||await checksum(input.data)!==input.checksum)fail('备份校验失败，文件可能已损坏，原记录未改变')
    return {source:'PWA 完整备份',data:validateData(input.data),skipped:0}
  }
  const rows=Array.isArray(input)?input:Array.isArray(input?.data)?input.data:Array.isArray(input?.records)?input.records:[input]
  if(rows.length>100000)fail('记录数量过多')
  const owners=[...new Set(rows.map(r=>r?.owner).filter(v=>typeof v==='string'))]
  if(owners.length>1&&!owner)return {source:'微信云开发导出',needsOwner:true,owners}
  if(owner&&!owners.includes(owner))fail('所选用户不在导出文件中')
  const selected=rows.filter(r=>!r?.owner||r.owner===(owner||owners[0]))
  const foods=new Map(core.foods.map(f=>[f.id,{...clone(f),custom:false,deleted:false}]))
  const records=[];let skipped=0,recognized=0
  for(const r of selected){
    if(['meal','target','workout'].includes(r?.kind)){records.push(record(r));recognized++}
    else if(['food','foodOverride'].includes(r?.kind)){
      const f=food({...r.food,deleted:!!r.deleted,updatedAt:r.updatedAt});foods.set(f.id,f);recognized++
    }else if(['request','foodName'].includes(r?.kind))skipped++
    else fail('无法识别导出文件，请选择 tracker_records 集合的JSON/JSONL导出')
  }
  if(!recognized)fail('文件中没有可迁移的食物、餐饮、目标或健身记录')
  return {source:'微信云开发导出',skipped,data:validateData({foods:[...foods.values()],records,settings:[{id:'initialized',value:true}],drafts:[]})}
}
export function summarize(data){
  return {foods:data.foods.filter(f=>!f.deleted).length,meals:data.records.filter(r=>r.kind==='meal'&&r.items.length).length,targets:data.records.filter(r=>r.kind==='target').length,workouts:data.records.filter(r=>r.kind==='workout'&&r.trained!==null).length,drafts:data.drafts.length}
}
export async function restore(input,mode='merge'){
  const data=validateData(input)
  if(!['merge','replace'].includes(mode))fail('恢复方式无效')
  return db.transaction([...names,'recovery'],'readwrite',async s=>{
    const before=Object.fromEntries(await Promise.all(names.map(async name=>[name,await db.request(s[name].getAll())])))
    await db.request(s.recovery.put({id:'before-import',data:before,updatedAt:Date.now()}))
    for(const name of names){
      if(mode==='replace')await db.request(s[name].clear())
      for(const row of data[name]){
        if(mode==='merge'){
          const existing=await db.request(s[name].get(row.id))
          if(existing){
            const base=baseById.get(row.id)
            // First migration must bring personal built-in overrides over untouched seed rows.
            const untouchedSeed=name==='foods'&&base&&!existing.updatedAt&&!existing.deleted&&!existing.custom&&existing.version===base.version&&existing.name===base.name&&JSON.stringify(existing.nutrients)===JSON.stringify(base.nutrients)
            if(!untouchedSeed)continue
          }
        }
        await db.request(s[name].put(clone(row)))
      }
    }
    return summarize(data)
  })
}
export async function undoRestore(){
  return db.transaction([...names,'recovery'],'readwrite',async s=>{
    const recovery=await db.request(s.recovery.get('before-import'))
    if(!recovery)fail('没有可撤销的导入')
    for(const name of names){
      await db.request(s[name].clear())
      for(const row of recovery.data[name])await db.request(s[name].put(row))
    }
    await db.request(s.recovery.delete('before-import'))
  })
}
const cell=value=>{
  let text=String(value??'')
  if(/^[\s]*[=+\-@]/.test(text))text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')
export function mealCSV(data){
  const rows=[['日期','餐次','食物','数量','单位','营养基准数量','碳水(g)','蛋白质(g)','脂肪(g)','热量(kcal)']]
  for(const r of data.records.filter(r=>r.kind==='meal').sort((a,b)=>a.date.localeCompare(b.date)||a.meal.localeCompare(b.meal))){
    for(const i of r.items){const t=core.total([i]);rows.push([r.date,core.meals.find(m=>m.id===r.meal).name,i.food.name,core.grams(i.weight),core.foodUnit(i.food),i.food.basis||100,...core.keys.map(k=>core.display(t[k])),core.display(core.energy(t))])}
  }
  return csv(rows)
}
export function dailyCSV(data){
  const dates=[...new Set(data.records.map(r=>r.date))].sort()
  const rows=[['日期','碳水(g)','蛋白质(g)','脂肪(g)','热量(kcal)','碳水目标(g)','蛋白质目标(g)','脂肪目标(g)','健身状态']]
  const targets=data.records.filter(r=>r.kind==='target')
  for(const date of dates){
    const t=core.dayTotal(data.records.filter(r=>r.kind==='meal'&&r.date===date)),goal=core.targetForDate(targets,date),workout=data.records.find(r=>r.kind==='workout'&&r.date===date)
    rows.push([date,...core.keys.map(k=>core.display(t[k])),core.display(core.energy(t)),...core.keys.map(k=>goal?core.grams(goal.values[k]):''),workout?.trained===true?'练了':workout?.trained===false?'没练':'未记录'])
  }
  return csv(rows)
}
export function foodCSV(data){
  return csv([['名称','基准数量','单位','碳水(g)','蛋白质(g)','脂肪(g)','来源','状态'],...data.foods.map(f=>[f.name,f.basis||100,core.foodUnit(f),...core.keys.map(k=>core.grams(f.nutrients[k])),f.custom?'自定义':'内置',f.deleted?'已删除':'使用中'])])
}
