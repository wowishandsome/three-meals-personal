// Presentation helpers only. Nutrition, stored meal snapshots and schema stay in legacy/core and model.
export function shiftDate(date,step){
  const value=new Date(date+'T00:00:00Z');value.setUTCDate(value.getUTCDate()+step)
  return value.toISOString().slice(0,10)
}
export function usage(records,catalog){
  const active=new Map(catalog.map(f=>[f.id,f])),recent=new Map(),frequency=new Map()
  const meals=records.filter(r=>r.kind==='meal'&&r.items?.length).slice().sort((a,b)=>b.date.localeCompare(a.date)||(b.updatedAt||0)-(a.updatedAt||0))
  for(const meal of meals)for(const item of meal.items){
    const food=active.get(item.food.id)
    if(!food)continue
    frequency.set(food.id,(frequency.get(food.id)||0)+1)
    if(!recent.has(food.id)&&(food.unit||'克')===(item.food.unit||'克'))recent.set(food.id,{food,weight:item.weight,date:meal.date})
  }
  return {recent:[...recent.values()],frequency}
}
export function previousMeal(records,date,meal){
  return records.filter(r=>r.kind==='meal'&&r.meal===meal&&r.date<date&&r.items?.length).sort((a,b)=>b.date.localeCompare(a.date))[0]||null
}
export function quantityPresets(unit){return unit==='克'?[50,100,150,200,300]:[0.5,1,2,3,4]}
export function suggestedQuantity(food,recent){return recent.find(r=>r.food.id===food.id)?.weight/10||(food.unit&&food.unit!=='克'?1:100)}
