import core from './legacy/core.js'
import * as db from './db.js'
const clone=x=>JSON.parse(JSON.stringify(x))
const conflict=()=>core.fail('记录已在另一个页面更新，请返回重新读取；当前草稿仍保留。','CONFLICT')
export async function initialize(){
  await db.transaction(['settings','foods'],'readwrite',async s=>{
    if(await db.request(s.settings.get('initialized')))return
    for(const f of core.foods)await db.request(s.foods.put({...clone(f),custom:false,deleted:false}))
    await db.request(s.settings.put({id:'initialized',value:true}))
  })
}
export async function catalog(){
  const order=new Map(core.foods.map((f,index)=>[f.id,index]))
  return(await db.all('foods')).filter(f=>!f.deleted).sort((a,b)=>(order.get(a.id)??9999)-(order.get(b.id)??9999)||a.name.localeCompare(b.name,'zh-CN'))
}
export async function records(){return db.all('records')}
export async function day(date){
  core.pastDate(date)
  const rows=await records()
  return {date,meals:rows.filter(r=>r.kind==='meal'&&r.date===date),target:core.targetForDate(rows.filter(r=>r.kind==='target'),date)}
}
export async function saveMeal(date,meal,rows,revision){
  core.pastDate(date)
  if(!core.meals.some(m=>m.id===meal))core.fail('餐次无效')
  if(rows.length<1||rows.length>100)core.fail('每餐请选择1～100种食物')
  const id='meal|'+date+'|'+meal
  return db.transaction(['records','foods','drafts'],'readwrite',async s=>{
    const previous=await db.request(s.records.get(id))
    if((previous?.revision||0)!==revision)conflict()
    const used=new Set(),items=[]
    for(const row of rows){
      if(used.has(row.food.id))core.fail('食物重复')
      used.add(row.food.id)
      const current=await db.request(s.foods.get(row.food.id))
      const old=previous?.items.find(i=>i.food.id===row.food.id)
      if((!current||current.deleted)&&(!old||row.useCurrentRatio))core.fail('该食物已删除，请重新选择')
      const food=old&&!row.useCurrentRatio?old.food:current
      if(core.foodUnit(food)!==core.foodUnit(row.food))core.fail('计量单位已变化，请重新选择食物')
      items.push({food:clone(food),weight:core.quantity(row.input,food)})
    }
    const record={id,kind:'meal',date,meal,items,totals:core.total(items),revision:revision+1,updatedAt:Date.now()}
    await db.request(s.records.put(record))
    await db.request(s.drafts.delete(id))
    return record
  })
}
export async function deleteMeal(date,meal,revision){
  core.pastDate(date)
  const id='meal|'+date+'|'+meal
  return db.transaction(['records','drafts'],'readwrite',async s=>{
    const old=await db.request(s.records.get(id))
    if((old?.revision||0)!==revision)conflict()
    await db.request(s.records.put({id,kind:'meal',date,meal,items:[],totals:core.zero(),revision:revision+1,updatedAt:Date.now()}))
    await db.request(s.drafts.delete(id))
  })
}
export async function saveTarget(values,date,revision){
  if(date!==core.today())core.fail('日期已变化，请重新打开每日目标后保存')
  const parsed=Object.fromEntries(core.keys.map(k=>[k,core.tenths(values[k],true)]))
  const id='target|'+date
  return db.transaction(['records','drafts'],'readwrite',async s=>{
    const old=await db.request(s.records.get(id))
    if((old?.revision||0)!==revision)conflict()
    await db.request(s.records.put({id,kind:'target',date,values:parsed,revision:revision+1,updatedAt:Date.now()}))
    await db.request(s.drafts.delete('target'))
  })
}
export async function saveWorkout(date,trained,revision){
  core.pastDate(date)
  if(![true,false,null].includes(trained))core.fail('健身状态无效')
  const id='workout|'+date
  return db.transaction(['records'],'readwrite',async s=>{
    const old=await db.request(s.records.get(id))
    if((old?.revision||0)!==revision)conflict()
    await db.request(s.records.put({id,kind:'workout',date,trained,revision:revision+1,updatedAt:Date.now()}))
  })
}
export async function saveFood(id,name,values,revision){
  return db.transaction(['foods','drafts'],'readwrite',async s=>{
    const foods=await db.request(s.foods.getAll())
    const old=id?foods.find(f=>f.id===id):null
    if(id&&(!old||old.deleted||old.version!==revision))conflict()
    const input=core.customFoodInput(name,values,old&&core.foodUnit(old)!=='克'?1000:100)
    if(foods.some(f=>!f.deleted&&f.id!==id&&f.name.toLowerCase()===input.nameKey))core.fail('已有同名食物，请换一个名称')
    const food={id:id||'custom_'+crypto.randomUUID().replaceAll('-',''),name:input.name,nutrients:input.nutrients,version:old?old.version+1:1,unit:old?core.foodUnit(old):'克',basis:old?.basis||100,custom:old?!!old.custom:true,image:old?.image||'',deleted:false,updatedAt:Date.now()}
    await db.request(s.foods.put(food));await db.request(s.drafts.delete('food|'+(id||'new')))
    return food
  })
}
export async function deleteFood(id,revision){
  return db.transaction(['foods','drafts'],'readwrite',async s=>{
    const food=await db.request(s.foods.get(id))
    if(!food||food.deleted||food.version!==revision)conflict()
    await db.request(s.foods.put({...food,deleted:true,version:food.version+1,updatedAt:Date.now()}))
    await db.request(s.drafts.delete('food|'+id))
  })
}
export async function saveDraft(id,value){
  return db.put('drafts',{id,value,updatedAt:Date.now()})
}
export {core}
