import {core,initialize,catalog,records,saveMeal,deleteMeal,saveTarget,saveWorkout,saveFood,deleteFood,saveDraft} from './model.js'
import * as db from './db.js'
import {createBackup,parseImport,summarize,restore,undoRestore,mealCSV,dailyCSV,foodCSV} from './backup.js'
import {drawPoster} from './legacy/poster.js'
import {APP_VERSION} from './version.js'
import {shiftDate,usage,previousMeal,quantityPresets,suggestedQuantity} from './ui.js'
const $=s=>document.querySelector(s),app=$('#app')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const labels={carbs:'碳水',protein:'蛋白质',fat:'脂肪'}
const S={catalog:[],records:[],view:'',epoch:0,dirty:false,busy:false,pendingDraft:Promise.resolve(),editor:null,food:null,target:null,selected:new Set(),foodQuery:'',foodTab:'all',libraryQuery:'',pickerTab:'all',favorites:[],theme:'auto',activeQuantity:-1,diaryDate:core.today(),month:core.today().slice(0,7),selectedDate:core.today(),importRaw:'',imported:null,waitingWorker:null,applyingUpdate:false,poster:null}
const clone=x=>JSON.parse(JSON.stringify(x))
const asset=f=>'./assets/'+f
const foodImage=f=>f.image?'<img class="food-image" src="'+asset(f.id+'.png')+'" alt="">':'<span class="food-symbol" aria-hidden="true">食</span>'
const chev=direction=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="'+(direction==='right'?'m9 5 7 7-7 7':'m15 5-7 7 7 7')+'"/></svg>'
function page(title,subtitle='',back='#/home'){
  const child=['editor','food','targets'].includes(S.view)
  return '<div class="page-heading"><div class="heading-row">'+(child?'<a class="back" aria-label="返回'+(back.startsWith('#/meals')?'当日记录':back.startsWith('#/foods')?'食物列表':'首页')+'" href="'+back+'">'+chev('left')+'</a>':'')+'<h1>'+esc(title)+'</h1></div>'+(subtitle?'<p class="subtitle">'+esc(subtitle)+'</p>':'')+'</div><div id="page-error" class="error" role="alert"></div>'
}
function empty(message){return '<div class="empty"><p>'+esc(message)+'</p></div>'}
function icon(name){
  const paths={diary:'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',foods:'M8 3v7m-3-7v5a3 3 0 0 0 6 0V3M8 11v10M18 3c-3 3-3 8 0 9V3v18',workout:'M3 8v8m4-11v14m10-14v14m4-11v8M7 12h10',history:'M4 20V10m8 10V4m8 16V7',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z',trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',plus:'M12 5v14M5 12h14'}
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[name]||paths.diary)+'"/></svg>'
}
function navigation(){
  const active=['home','meals','editor'].includes(S.view)?'home':['food','foods'].includes(S.view)?'foods':S.view==='targets'?'data':S.view
  $('#bottom-nav').innerHTML=[['home','今日','diary'],['foods','食物','foods'],['workout','健身','workout'],['history','统计','history'],['data','我的','settings']].map(([route,label,key])=>'<a href="#/'+route+'" '+(active===route?'aria-current="page"':'')+'>'+icon(key)+'<span>'+label+'</span></a>').join('')
  document.body.dataset.view=S.view
}
function applyTheme(value){S.theme=['auto','light','dark'].includes(value)?value:'auto';document.documentElement.dataset.theme=S.theme;const dark=S.theme==='dark'||S.theme==='auto'&&matchMedia('(prefers-color-scheme:dark)').matches;$('meta[name="theme-color"]').content=dark?'#101712':'#f4f6f2'}
function favoriteButton(food){return '<button class="favorite '+(S.favorites.includes(food.id)?'is-favorite':'')+'" data-action="favorite" data-id="'+esc(food.id)+'" aria-label="'+(S.favorites.includes(food.id)?'取消常用':'设为常用')+esc(food.name)+'" aria-pressed="'+S.favorites.includes(food.id)+'">'+icon('star')+'</button>'}
function macro(t){return '<div class="macros">'+core.keys.map(k=>'<span>'+labels[k]+' '+core.display(t[k])+'g</span>').join('')+'<span>'+core.display(core.energy(t))+' 千卡</span></div>'}
function nutrition(t,target){
  return '<div class="nutrition-grid">'+core.nutritionCards(t,target).map(c=>'<section class="nutrition '+c.key+'"><div class="between"><span>'+c.label+'</span><span class="unit">g</span></div><div class="value">'+c.value+'<span class="target-value"> / '+c.target+'</span></div><div class="progress"><span style="width:'+c.percent+'%"></span></div><div class="detail '+(c.over?'over':'')+'">'+c.detail.replace('还可摄入','剩余').replace(' 克','g')+'</div></section>').join('')+'</div>'
}
function footer(){return '<footer class="footer">三餐 · 运动 · 每一天 · '+APP_VERSION+'</footer>'}
function currentGoal(date=core.today()){return core.targetForDate(S.records.filter(r=>r.kind==='target'),date)}
function error(e){const form=$('#form-error'),box=form?.getClientRects().length?form:$('#page-error');if(box){box.textContent=db.storageMessage(e);box.scrollIntoView({block:'nearest'})}else toast(db.storageMessage(e))}
let toastTimer
function toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').hidden=false;toastTimer=setTimeout(()=>{$('#toast').hidden=true},3500)}
async function run(button,fn){
  if(S.busy)return
  S.busy=true;if(button)button.disabled=true
  try{await S.pendingDraft;await fn()}catch(e){error(e)}
  finally{S.busy=false;if(button?.isConnected)button.disabled=false}
}
function draft(id,value){
  S.dirty=true
  const snapshot=clone(value)
  S.pendingDraft=S.pendingDraft.catch(()=>{}).then(()=>saveDraft(id,snapshot)).catch(e=>{error(e);throw e})
  S.pendingDraft.catch(()=>{})
}
async function go(hash){
  if(S.busy)return
  const wasDirty=S.dirty
  try{await S.pendingDraft}catch{return}
  S.dirty=false
  if(location.hash===hash)await render();else location.hash=hash
  if(wasDirty)toast('未保存的修改已保留为草稿')
}
let previousHash=location.hash
let restoringHash=false
window.addEventListener('hashchange',async()=>{
  if(restoringHash){restoringHash=false;return}
  if(S.dirty){
    try{await S.pendingDraft}catch{restoringHash=true;location.replace(previousHash||'#/home');return}
  }
  S.dirty=false;previousHash=location.hash;await render()
})
window.addEventListener('beforeunload',e=>{if(S.dirty){e.preventDefault();e.returnValue=''}})
function home(params=new URLSearchParams()){meals(params)}
function meals(params){
  const date=core.pastDate(params.get('date')||core.today()),rows=S.records.filter(r=>r.kind==='meal'&&r.date===date),totals=core.dayTotal(rows)
  S.diaryDate=date
  const target=currentGoal(date),goal=target?core.energy(Object.fromEntries(core.keys.map(k=>[k,target.values[k]*1000]))):null,energy=core.energy(totals),trained=S.records.find(r=>r.kind==='workout'&&r.date===date)?.trained
  app.innerHTML=page('当日摄入')+'<div class="date-stepper"><button class="icon-button" data-action="date-move" data-step="-1" aria-label="前一天" '+(date==='2000-01-01'?'disabled':'')+'>'+chev('left')+'</button><label><span class="sr-only">记录日期</span><input id="meal-date" type="date" min="2000-01-01" max="'+core.today()+'" value="'+date+'"></label><button class="icon-button" data-action="date-move" data-step="1" aria-label="后一天" '+(date===core.today()?'disabled':'')+'>'+chev('right')+'</button><button class="text-button today-button" data-action="date-today" '+(date===core.today()?'disabled':'')+'>今天</button></div><section class="intake-panel"><div class="calories"><div><span class="small muted">摄入热量</span><div><strong>'+core.display(energy)+'</strong><span class="small muted"> 千卡</span></div></div><div class="energy-target"><a class="text-button" href="#/targets">调整目标 '+chev('right')+'</a><span class="small muted">'+(goal===null?'未设置目标':'目标 '+core.display(goal)+' · '+(energy>goal?'超出 ':'剩余 ')+core.display(Math.abs(goal-energy)))+'</span></div></div>'+nutrition(totals,target)+'</section><div class="section-heading"><h2>餐饮记录</h2><span class="small muted">'+rows.filter(r=>r.items.length).length+' / 4 餐已记录</span></div><div class="meal-list">'+core.meals.map(m=>{
    const r=rows.find(r=>r.meal===m.id),items=r?.items||[]
    return '<a class="meal-card" href="#/editor?date='+date+'&meal='+m.id+'" aria-label="'+m.name+(items.length?'，'+items.length+'种食物，编辑记录':'，添加食物')+'"><div class="meal-marker">'+m.name.slice(0,1)+'</div><div class="food-title"><div class="between"><h3>'+m.name+'</h3><span class="meal-energy">'+(items.length?core.display(core.energy(core.total(items)))+' <small>千卡</small>':'＋ 记录')+'</span></div><p class="summary">'+esc(items.length?items.map(i=>i.food.name+' '+core.grams(i.weight)+core.foodUnit(i.food)).join(' · '):'点击添加食物')+'</p></div>'+chev('right')+'</a>'
  }).join('')+'</div><a class="workout-shortcut" href="#/workout?date='+date+'">'+icon('workout')+'<span>当日健身</span><span class="muted">'+(trained===true?'练了 · 已记录':trained===false?'没练 · 已记录':'未记录')+'</span>'+chev('right')+'</a>'
}
function renderEditorRows(){
  const e=S.editor
  $('#editor-rows').innerHTML=e.rows.length?e.rows.map((row,index)=>{
    const latest=S.catalog.find(f=>f.id===row.food.id)
    const canUpdate=latest&&core.foodUnit(latest)===core.foodUnit(row.food)&&(latest.name!==row.food.name||JSON.stringify(latest.nutrients)!==JSON.stringify(row.food.nutrients))
    return '<section class="food-row '+(S.activeQuantity===index?'quantity-active':'')+'" data-index="'+index+'"><div class="record-line">'+foodImage(row.food)+'<div class="food-title"><h3>'+esc(row.food.name)+'</h3><span class="food-basis">每 '+(row.food.basis||100)+' '+core.foodUnit(row.food)+'</span></div><label class="quantity-input"><input aria-label="'+esc(row.food.name)+'数量" data-quantity="'+index+'" inputmode="decimal" enterkeyhint="next" type="text" maxlength="10" autocomplete="off" value="'+esc(row.input)+'"><span>'+core.foodUnit(row.food)+'</span></label><button class="remove-food icon-button" data-action="remove-row" data-index="'+index+'" aria-label="移除'+esc(row.food.name)+'">'+icon('trash')+'</button></div><div class="qty-error" id="qty-error-'+index+'" aria-live="polite"></div><div id="row-macro-'+index+'"></div><div class="quantity-tools" data-tools="'+index+'"><div class="quantity-presets">'+quantityPresets(core.foodUnit(row.food)).map(value=>'<button data-action="quantity-preset" data-index="'+index+'" data-value="'+value+'">'+value+'</button>').join('')+'</div><div class="between"><button class="text-button" data-action="quantity-repeat" data-index="'+index+'">再加一份</button><button class="text-button" data-action="quantity-next" data-index="'+index+'">'+(index<e.rows.length-1?'下一项 ↓':'完成输入')+'</button></div></div>'+(canUpdate?'<button class="text-button ratio-update" data-action="update-ratio" data-index="'+index+'">使用最新营养组成</button>':'')+'</section>'
  }).join(''):empty('还没添加食物，点下方一次选择多种。')
  recalculate()
}
function recalculate(){
  const items=[]
  S.editor.rows.forEach((row,index)=>{
    try{
      const item={food:row.food,weight:core.quantity(row.input,row.food)};items.push(item)
      $('#qty-error-'+index).textContent='';$('#row-macro-'+index).innerHTML=macro(core.total([item]))
    }catch(e){$('#qty-error-'+index).textContent=row.input?e.message:'请输入'+(core.foodUnit(row.food)==='克'?'克重':'数量');$('#row-macro-'+index).innerHTML=''}
  })
  const total=core.total(items)
  $('#meal-total').innerHTML='<div class="between"><span class="small">本餐合计</span><strong>'+core.display(core.energy(total))+' <small>千卡</small></strong></div>'+macro(total)
}
async function editor(params,epoch=S.epoch){
  const date=core.pastDate(params.get('date')||core.today()),meal=params.get('meal'),info=core.meals.find(m=>m.id===meal)
  if(!info)throw Error('餐次无效，请返回当日记录')
  const id='meal|'+date+'|'+meal,record=S.records.find(r=>r.id===id),saved=await db.get('drafts',id)
  if(epoch!==S.epoch)return
  S.editor={id,date,meal,revision:record?.revision||0,rows:(record?.items||[]).map(i=>({food:clone(i.food),input:core.grams(i.weight),useCurrentRatio:false}))}
  const usable=saved&&saved.value?.revision===S.editor.revision&&Array.isArray(saved.value.rows)
  if(usable)S.editor.rows=saved.value.rows
  S.activeQuantity=-1
  const previous=previousMeal(S.records,date,meal)
  app.innerHTML=page('记录'+info.name,date.replaceAll('-',' / '),'#/meals?date='+date)+(usable?'<div class="notice compact">已恢复草稿，保存后计入当日摄入。</div>':saved?'<div class="notice compact">本餐已有更新，当前显示最新记录；旧草稿仍在完整备份中。</div>':'')+'<div class="editor-toolbar"><span class="small muted">点击数量修改 · 支持小数</span>'+(record?.items.length?'<button class="text-button destructive" data-action="delete-meal">删除整餐</button>':'')+'</div>'+(previous?'<button class="repeat-meal" data-action="repeat-meal">重复上次'+info.name+' <span>'+previous.date.slice(5).replace('-',' / ')+' · '+previous.items.length+' 项</span>'+chev('right')+'</button>':'')+'<div id="editor-rows" class="record-list"></div><div id="form-error" class="error" role="alert"></div><div class="editor-dock"><div id="meal-total" class="total-strip"></div><div class="dock-buttons"><button class="secondary" data-action="open-picker">＋ 添加食物</button><button class="primary" data-action="save-meal">保存这一餐</button></div></div>'
  renderEditorRows()
}
function openPicker(){
  S.selected=new Set();$('#picker-search').value='';S.pickerTab='all';renderPicker();$('#food-picker').showModal();$('#close-picker').focus({preventScroll:true})
}
function renderPicker(){
  const query=$('#picker-search').value.trim().toLowerCase()
  const used=usage(S.records,S.catalog),rank=new Map(used.recent.map((r,i)=>[r.food.id,i]))
  const foods=S.catalog.filter(f=>f.name.toLowerCase().includes(query)&&(query||S.pickerTab==='all'||S.pickerTab==='recent'&&rank.has(f.id)||S.pickerTab==='favorites'&&S.favorites.includes(f.id)))
  if(!query&&S.pickerTab==='recent')foods.sort((a,b)=>rank.get(a.id)-rank.get(b.id))
  if(!query&&S.pickerTab==='all')foods.sort((a,b)=>(rank.get(a.id)??(S.favorites.includes(a.id)?9000:10000))-(rank.get(b.id)??(S.favorites.includes(b.id)?9000:10000)))
  $('#picker-tabs').innerHTML=[['recent','最近'],['favorites','常用'],['all','全部']].map(([id,name])=>'<button data-action="picker-tab" data-tab="'+id+'" aria-pressed="'+(S.pickerTab===id)+'" class="'+(S.pickerTab===id?'active':'')+'">'+name+'</button>').join('')
  $('#picker-list').innerHTML=foods.length?foods.map(f=>{const existing=S.editor.rows.some(r=>r.food.id===f.id);return '<div class="picker-option '+(existing?'already-added':'')+'"><label class="pick-body">'+foodImage(f)+'<span class="food-title"><strong>'+esc(f.name)+'</strong><small>'+ (existing?'已在本餐，可直接修改数量':'默认 '+suggestedQuantity(f,used.recent)+' '+core.foodUnit(f)+(rank.has(f.id)?' · 上次用量':''))+'</small></span><input type="checkbox" data-pick="'+esc(f.id)+'" aria-label="选择'+esc(f.name)+'" '+(existing?'disabled ':S.selected.has(f.id)?'checked':'')+'></label>'+favoriteButton(f)+'</div>'}).join(''):empty(S.pickerTab==='favorites'&&!query?'点击食物旁的星标，加入常用。':S.pickerTab==='recent'&&!query?'保存一餐后，常吃的食物会出现在这里。':'没有匹配的食物，可到食物库添加。')
  $('#picker-count').textContent=S.selected.size?'已选择 '+S.selected.size+' 种食物':'可一次选择多种食物'
  $('#confirm-picker').disabled=!S.selected.size
}
function draftMeal(){draft(S.editor.id,{revision:S.editor.revision,rows:S.editor.rows})}
async function targets(params,epoch=S.epoch){
  const date=core.today(),current=currentGoal(date),same=S.records.find(r=>r.id==='target|'+date),drafted=await db.get('drafts','target')
  if(epoch!==S.epoch)return
  S.target={date,revision:same?.revision||0,values:Object.fromEntries(core.keys.map(k=>[k,current?core.grams(current.values[k]):'']))}
  if(drafted?.value.date===date&&drafted.value.revision===S.target.revision)S.target.values=drafted.value.values
  const initial=params.get('initial')==='1'
  app.innerHTML=page(initial?'先设定每日目标':'每日营养目标','从今天生效，历史目标保持不变。')+'<form id="target-form"><div class="form-group">'+core.keys.map(k=>'<label class="target-field"><span class="label">'+labels[k]+'</span><input data-target="'+k+'" aria-label="'+labels[k]+'每日目标" inputmode="decimal" enterkeyhint="next" maxlength="10" required value="'+esc(S.target.values[k])+'" placeholder="0.0"><span>克</span></label>').join('')+'</div><p class="form-hint">可填 0，保留 1 位小数 · '+date+' 起生效</p><div id="form-error" class="error" role="alert"></div><button type="submit" class="primary full">保存每日目标</button></form>'+(initial?'<a class="text-button full" href="#/data">已有备份？导入原记录</a>':'')
}
function foods(){
  app.innerHTML=page('食物营养组成')+'<div class="library-search"><label><span class="sr-only">搜索食物库</span><input class="search-input" id="library-search" type="search" placeholder="搜索食物名称" value="'+esc(S.libraryQuery)+'"></label><a class="primary" href="#/food" aria-label="添加食物">'+icon('plus')+'添加</a></div><div class="tabs" role="group" aria-label="食物分类">'+[['all','全部'],['favorites','常用'],['builtin','内置'],['custom','自定义']].map(([tab,name])=>'<button data-action="food-tab" data-tab="'+tab+'" class="'+(S.foodTab===tab?'active':'')+'">'+name+'</button>').join('')+'</div><p id="food-count" class="small muted"></p><div id="library-list" class="library-list"></div>'
  filterLibrary()
}
function filterLibrary(){
  const visible=S.catalog.filter(f=>(S.foodTab==='all'||S.foodTab==='favorites'&&S.favorites.includes(f.id)||S.foodTab==='custom'&&f.custom||S.foodTab==='builtin'&&!f.custom)&&f.name.toLowerCase().includes(S.libraryQuery.toLowerCase()))
  $('#food-count').textContent='共 '+visible.length+' 项 · 点击食物编辑或删除'
  $('#library-list').innerHTML=visible.length?visible.map(f=>'<div class="library-row"><a class="food-list-item" href="#/food?id='+encodeURIComponent(f.id)+'">'+foodImage(f)+'<div class="food-title"><div class="between"><h3>'+esc(f.name)+'</h3><span class="food-basis">每 '+(f.basis||100)+' '+core.foodUnit(f)+'</span></div><div class="macros">'+core.keys.map(k=>'<span>'+labels[k]+' '+core.grams(f.nutrients[k])+'g</span>').join('')+'</div></div></a>'+favoriteButton(f)+'</div>').join(''):empty('没有匹配的食物，可以添加一项。')
}
async function foodForm(params,epoch=S.epoch){
  const id=params.get('id'),food=id?S.catalog.find(f=>f.id===id):null
  if(id&&!food)throw Error('食物已删除，请返回列表')
  S.food={id:food?.id||'',revision:food?.version||0,name:food?.name||'',unit:core.foodUnit(food||{}),basis:food?.basis||100,values:Object.fromEntries(core.keys.map(k=>[k,food?core.grams(food.nutrients[k]):'']))}
  const drafted=await db.get('drafts','food|'+(id||'new'))
  if(epoch!==S.epoch)return
  if(drafted?.value.revision===S.food.revision){S.food.name=drafted.value.name;S.food.values=drafted.value.values}
  app.innerHTML=page(food?'编辑食物':'添加食物','按你提供的营养组成计算。','#/foods')+'<form id="food-form"><label class="field"><span>食物名称</span><input id="food-name" maxlength="30" required value="'+esc(S.food.name)+'" placeholder="例如：原味酸奶" autocomplete="off"></label><div class="notice">以下填写每 <strong>'+S.food.basis+' '+S.food.unit+'</strong> 的营养含量'+(S.food.unit!=='克'?'，记餐时按'+S.food.unit+'输入数量。':'。')+'</div>'+core.keys.map(k=>'<label class="target-field"><span class="label">'+labels[k]+'</span><input aria-label="'+labels[k]+'含量" data-food-nutrient="'+k+'" inputmode="decimal" maxlength="8" value="'+esc(S.food.values[k])+'" placeholder="0.0" required><span>克</span></label>').join('')+'<div id="form-error" class="error" role="alert"></div><div class="sticky-actions"><a class="secondary" href="#/foods">取消</a><button class="primary" type="submit">'+(food?'保存修改':'保存食物')+'</button></div></form>'+(food?'<div class="panel"><p class="small muted">从列表移除后，已有餐饮会保留当时的食物名称和营养组成。</p><button class="danger full" style="margin-top:14px" data-action="delete-food">删除这项食物</button></div>':'')
}
function workout(params){
  if(params.has('date')){S.selectedDate=core.pastDate(params.get('date'));S.month=S.selectedDate.slice(0,7)}
  if(params.has('month'))S.month=core.month(params.get('month'))
  if(S.month>core.today().slice(0,7))S.month=core.today().slice(0,7)
  if(!S.selectedDate.startsWith(S.month))S.selectedDate=S.month===core.today().slice(0,7)?core.today():S.month+'-01'
  app.innerHTML=page('记录健身','练了，给日历留一个绿点。')+'<section class="panel"><div class="month-control"><button data-action="month-move" data-step="-1" aria-label="上个月">'+chev('left')+'</button><label><span class="sr-only">健身月份</span><input id="workout-month" type="month" min="2000-01" max="'+core.today().slice(0,7)+'" value="'+S.month+'"></label><button data-action="month-move" data-step="1" aria-label="下个月" '+(S.month===core.today().slice(0,7)?'disabled':'')+'>'+chev('right')+'</button></div><div id="calendar" class="calendar"></div><div class="calendar-caption"><span class="day-dot"></span><span>练过的日子</span><span id="workout-count" style="margin-left:auto"></span></div></section><section class="panel"><div class="between"><h2 id="selected-day"></h2><span id="workout-status" class="badge"></span></div><div class="workout-actions"><button class="primary" data-action="trained" data-trained="yes">练了</button><button class="secondary" data-action="trained" data-trained="no">没练</button></div><button class="text-button full" data-action="trained" data-trained="clear">清除记录</button></section><button class="outline full" data-action="export-poster">导出本月图片</button>'
  renderCalendar()
}
function renderCalendar(){
  const cells=core.calendar(S.month,S.records.filter(r=>r.kind==='workout'),core.today())
  $('#calendar').innerHTML=['一','二','三','四','五','六','日'].map(x=>'<div class="weekday">'+x+'</div>').join('')+cells.map(c=>c.blank?'<span></span>':'<button class="day '+(c.today?'today ':'')+(c.date===S.selectedDate?'selected':'')+'" aria-label="'+c.date+(c.trained?' 已健身':'')+'" data-action="select-day" data-date="'+c.date+'" '+(c.future?'disabled':'')+'><span>'+c.day+'</span><span class="day-dot '+(c.trained?'trained':'')+'"></span></button>').join('')
  const r=S.records.find(r=>r.kind==='workout'&&r.date===S.selectedDate)
  $('#workout-count').textContent='本月 '+cells.filter(c=>c.trained).length+' 天'
  $('#selected-day').textContent=S.selectedDate.replaceAll('-',' / ')
  $('#workout-status').textContent=r?.trained===true?'已记录 · 练了':r?.trained===false?'已记录 · 没练':'未记录'
  document.querySelectorAll('[data-trained]').forEach(b=>b.classList.toggle('chosen',r?.trained===true&&b.dataset.trained==='yes'||r?.trained===false&&b.dataset.trained==='no'))
}
async function exportPoster(){
  const cells=core.calendar(S.month,S.records.filter(r=>r.kind==='workout'),core.today())
  const canvas=document.createElement('canvas'),height=260+cells.length/7*52
  canvas.width=1080;canvas.height=height*3
  const ctx=canvas.getContext('2d');ctx.scale(3,3);drawPoster(ctx,S.month,cells)
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
  if(!blob)throw Error('图片未能生成，请重试')
  if(S.poster)URL.revokeObjectURL(S.poster.url)
  const file=new File([blob],'健身月历-'+S.month+'.png',{type:'image/png'}),url=URL.createObjectURL(blob)
  S.poster={file,url};$('#poster-image').src=url;$('#download-poster').href=url;$('#download-poster').download=file.name
  $('#poster-dialog').showModal()
}
function historyView(params){
  const month=core.month(params.get('month')||core.today().slice(0,7))
  const rows=S.records.filter(r=>r.date.startsWith(month)),meals=rows.filter(r=>r.kind==='meal'&&r.items.length),t=core.dayTotal(meals),days=[...new Set(rows.filter(r=>r.kind!=='target').map(r=>r.date))].sort().reverse()
  const eatingDays=new Set(meals.map(r=>r.date)).size
  app.innerHTML=page('历史统计','从每天的记录，看见自己的节奏。')+'<div class="date-row"><label for="history-month">查看月份</label><input id="history-month" type="month" min="2000-01" max="'+core.today().slice(0,7)+'" value="'+month+'"></div><div class="summary-grid"><div class="summary-item"><span class="small muted">有饮食记录的日子</span><strong>'+eatingDays+' 天</strong></div><div class="summary-item"><span class="small muted">健身天数</span><strong>'+rows.filter(r=>r.kind==='workout'&&r.trained===true).length+' 天</strong></div></div><div class="panel"><h2>本月累计摄入</h2>'+macro(t)+'<p class="small muted" style="margin-top:12px">有饮食记录日期的平均热量：'+(eatingDays?core.display(core.energy(t)/eatingDays):'0.0')+' 千卡</p></div><div class="panel"><h2>每日记录</h2>'+(days.length?days.map(date=>{
    const mt=core.dayTotal(meals.filter(r=>r.date===date)),w=rows.find(r=>r.kind==='workout'&&r.date===date)
    return '<a class="history-row" href="#/meals?date='+date+'"><div class="between"><strong>'+date+'</strong><span class="badge">'+(w?.trained===true?'练了':w?.trained===false?'没练':'健身未记录')+'</span></div>'+macro(mt)+'</a>'
  }).join(''):empty('这个月还没有记录'))+'</div><a class="secondary full" href="#/data">导出统计 CSV</a>'
}
async function dataView(epoch=S.epoch){
  const data=await db.snapshot(),counts=summarize(data),last=await db.get('settings','lastBackupAt')
  let persistent=false
  try{persistent=!!(await navigator.storage?.persisted?.())}catch{}
  const recovery=await db.get('recovery','before-import')
  if(epoch!==S.epoch)return
  app.innerHTML=page('我的')+'<section class="panel"><a class="settings-link" href="#/targets">'+icon('diary')+'<span>每日营养目标</span>'+chev('right')+'</a><p class="settings-label">显示模式</p><div class="tabs theme-tabs" aria-label="显示模式">'+[['auto','跟随系统'],['light','浅色'],['dark','深色']].map(([id,label])=>'<button data-action="theme" data-theme="'+id+'" class="'+(S.theme===id?'active':'')+'" aria-pressed="'+(S.theme===id)+'">'+label+'</button>').join('')+'</div></section><section class="panel"><h2>本机数据与备份</h2><div class="counts"><span>'+counts.foods+' 项食物</span><span>'+counts.meals+' 餐记录</span><span>'+counts.workouts+' 条健身</span><span>'+counts.targets+' 次目标</span><span>'+counts.drafts+' 份草稿</span></div><p class="small muted">上次备份：'+(last?new Date(last.value).toLocaleString('zh-CN'):'尚未导出')+'</p><div class="data-actions"><button class="primary" data-action="backup">导出完整 JSON 备份</button><button class="text-button" data-action="persist">'+(persistent?'已获得持久存储许可':'申请保护本机数据')+'</button></div><p class="small muted">记录只存本机。请把备份保存在“文件”，以便换机或恢复。</p></section><details class="panel" id="restore-section" '+(S.imported?'open':'')+'><summary>恢复备份 / 迁移旧记录</summary><p class="small muted">支持本应用 JSON，以及原微信 tracker_records 的 JSON / JSONL，全部在本机处理。</p><label class="field"><span>选择备份或迁移文件</span><input class="file-input" id="import-file" type="file" accept=".json,.jsonl,.ndjson,application/json"></label><div id="import-preview"></div><div id="form-error" class="error" role="alert"></div>'+(recovery?'<button class="text-button full" data-action="undo-import">撤销上次导入</button>':'')+'</details><details class="panel"><summary>导出 CSV 表格</summary><div class="data-actions"><button class="outline" data-action="csv" data-kind="meals">餐饮明细 CSV</button><button class="outline" data-action="csv" data-kind="daily">每日统计与健身 CSV</button><button class="outline" data-action="csv" data-kind="foods">食物营养组成 CSV</button></div></details><section class="panel"><button class="settings-link full" data-action="check-update"><span>检查程序更新</span><span class="small muted">'+APP_VERSION+'</span>'+chev('right')+'</button></section><details class="panel"><summary>安装与数据保存说明</summary><ol class="install-steps"><li>在 Safari 打开网址，点底部“…”菜单里的“共享”，或方框向上箭头。</li><li>选择“添加到主屏幕”，开启“作为网页 App 打开”。</li><li>从桌面进入，等待“离线已就绪”。</li></ol><p class="small muted">更新不清空本机记录。删除网站数据、重置或换手机时需要独立 JSON 备份。请固定从桌面图标使用。</p></details>'+footer()
  if(S.imported)renderImportPreview()
}
function renderImportPreview(){
  const box=$('#import-preview'),i=S.imported
  if(!box||!i)return
  if(i.needsOwner){box.innerHTML='<div class="notice">文件包含多个微信用户，请先选择自己的数据。不会自动混合不同用户。</div><label class="field"><span>选择要迁移的用户</span><select id="import-owner"><option value="">请选择</option>'+i.owners.map((id,n)=>'<option value="'+esc(id)+'">用户 '+(n+1)+' · 编号末尾 '+esc(id.slice(-6))+'</option>').join('')+'</select></label>';return}
  const c=summarize(i.data)
  box.innerHTML='<div class="notice">已检查：'+esc(i.source)+'<div class="counts"><span>'+c.foods+' 项食物</span><span>'+c.meals+' 餐记录</span><span>'+c.workouts+' 条健身</span><span>'+c.targets+' 次目标</span><span>'+c.drafts+' 份草稿</span></div>'+(i.skipped?'已跳过 '+i.skipped+' 条云端提交回执及名称索引。':'')+'</div><label class="radio-option"><input type="radio" name="restore-mode" value="merge" checked><span>合并：保留已有记录及已修改的食物，补齐其余内容</span></label><label class="radio-option"><input type="radio" name="restore-mode" value="replace"><span>完整替换：使用备份中的全部记录和设置</span></label><button class="primary full" data-action="restore">确认导入</button><p class="small muted" style="margin-top:12px">导入会在一个事务中完成；失败保持原样，成功后可撤销一次。</p>'
}
async function download(content,type,filename){
  const blob=content instanceof Blob?content:new Blob([content],{type}),file=new File([blob],filename,{type:blob.type})
  // Called after data preparation; downloads are the fallback when a share sheet is unavailable.
  if(navigator.canShare?.({files:[file]})&&navigator.share){
    try{await navigator.share({files:[file],title:filename});return true}catch(e){if(e.name==='AbortError')return false}
  }
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
  return true
}
async function render(){
  const epoch=++S.epoch
  try{
    const [foods,data,favorites,theme]=await Promise.all([catalog(),records(),db.get('settings','uiFavorites'),db.get('settings','uiTheme')])
    if(epoch!==S.epoch)return
    S.catalog=foods;S.records=data;S.favorites=Array.isArray(favorites?.value)?favorites.value.filter(id=>typeof id==='string'):[];applyTheme(theme?.value||'auto')
    const [route,query='']=(location.hash.slice(2)||'home').split('?'),params=new URLSearchParams(query)
    S.view=route
    if(route==='home'&&!S.records.some(r=>r.kind==='target')){
      history.replaceState(null,'','#/targets?initial=1');previousHash=location.hash;S.view='targets';await targets(new URLSearchParams('initial=1'))
    }else if(route==='home')home(params)
    else if(route==='meals')meals(params)
    else if(route==='editor')await editor(params)
    else if(route==='targets')await targets(params)
    else if(route==='foods')foodsView()
    else if(route==='food')await foodForm(params)
    else if(route==='workout')workout(params)
    else if(route==='history')historyView(params)
    else if(route==='data')await dataView()
    else{history.replaceState(null,'','#/home');home()}
    if(epoch===S.epoch){navigation();window.scrollTo(0,0);document.title=(app.querySelector('h1')?.textContent||'三餐有数')+' · 三餐有数'}
  }catch(e){app.innerHTML=page('暂时无法打开记录')+'<div class="error" role="alert">'+esc(db.storageMessage(e))+'</div><button class="secondary full" data-action="reload">重新读取本机数据</button><p class="small muted">请保留本网页数据，不要通过清空存储来排查。</p>'}
}
// Avoid shadowing the foods loaded in render().
const foodsView=foods
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#/"]')
  if(a){e.preventDefault();go(a.getAttribute('href'));return}
  const b=e.target.closest('[data-action]')
  if(!b)return
  const action=b.dataset.action
  if(action==='open-picker'){openPicker();return}
  if(action==='remove-row'){S.editor.rows.splice(Number(b.dataset.index),1);S.activeQuantity=-1;draftMeal();renderEditorRows();return}
  if(action==='update-ratio'){const row=S.editor.rows[Number(b.dataset.index)];row.food=clone(S.catalog.find(f=>f.id===row.food.id));row.useCurrentRatio=true;draftMeal();renderEditorRows();return}
  if(action==='food-tab'){S.foodTab=b.dataset.tab;foods();return}
  if(action==='picker-tab'){S.pickerTab=b.dataset.tab;renderPicker();return}
  if(action==='date-move'){go('#/home?date='+shiftDate(S.diaryDate,Number(b.dataset.step)));return}
  if(action==='date-today'){go('#/home');return}
  if(action==='quantity-preset'||action==='quantity-repeat'){
    const index=Number(b.dataset.index),row=S.editor.rows[index]
    try{const value=action==='quantity-preset'?String(b.dataset.value):core.grams(core.quantity(row.input,row.food)*2);core.quantity(value,row.food);row.input=value;const input=$('[data-quantity="'+index+'"]');input.value=value;draftMeal();recalculate();input.focus({preventScroll:true});input.select()}catch(e){toast(e.message)}return
  }
  if(action==='quantity-next'){
    const next=$('[data-quantity="'+(Number(b.dataset.index)+1)+'"]')
    if(next){next.focus();next.select();next.closest('.food-row').scrollIntoView({block:'nearest'})}else{document.activeElement?.blur();S.activeQuantity=-1;document.querySelectorAll('.food-row').forEach(row=>row.classList.remove('quantity-active'))}return
  }
  if(action==='repeat-meal'){
    const previous=previousMeal(S.records,S.editor.date,S.editor.meal),before=S.editor.rows.length
    for(const item of previous?.items||[]){
      const current=S.catalog.find(f=>f.id===item.food.id)
      if(current&&core.foodUnit(current)===core.foodUnit(item.food)&&!S.editor.rows.some(r=>r.food.id===current.id)&&S.editor.rows.length<100)S.editor.rows.push({food:clone(current),input:core.grams(item.weight),useCurrentRatio:true})
    }
    if(S.editor.rows.length>before){draftMeal();renderEditorRows();toast('已按当前食物组成重复，用量可直接修改')}else toast('食物已在本餐，或原食物已移除')
    return
  }
  if(action==='select-day'){S.selectedDate=b.dataset.date;renderCalendar();return}
  if(action==='month-move'){
    try{const month=core.shiftMonth(S.month,Number(b.dataset.step));if(month<=core.today().slice(0,7)){S.month=month;workout(new URLSearchParams())}}catch(e){toast(e.message)}return
  }
  run(b,async()=>{
    if(action==='favorite'){
      const id=b.dataset.id,next=S.favorites.includes(id)?S.favorites.filter(f=>f!==id):[...S.favorites,id]
      if(next.length>200)throw Error('常用食物最多200项')
      await db.put('settings',{id:'uiFavorites',value:next});S.favorites=next
      if($('#food-picker').open)renderPicker();else filterLibrary()
    }else if(action==='theme'){
      await db.put('settings',{id:'uiTheme',value:b.dataset.theme});applyTheme(b.dataset.theme)
      document.querySelectorAll('[data-action="theme"]').forEach(button=>{button.classList.toggle('active',button.dataset.theme===S.theme);button.setAttribute('aria-pressed',String(button.dataset.theme===S.theme))})
    }else if(action==='save-meal'){
      await saveMeal(S.editor.date,S.editor.meal,S.editor.rows,S.editor.revision);S.dirty=false;location.hash='#/meals?date='+S.editor.date;toast('这一餐已保存在本机')
    }else if(action==='delete-meal'){
      if(!confirm('删除这一餐的全部食物？'))return
      await deleteMeal(S.editor.date,S.editor.meal,S.editor.revision);S.dirty=false;location.hash='#/meals?date='+S.editor.date;toast('这一餐已删除')
    }else if(action==='delete-food'){
      if(!confirm('从食物列表删除“'+S.food.name+'”？已有餐饮记录会保留。'))return
      await deleteFood(S.food.id,S.food.revision);S.dirty=false;location.hash='#/foods';toast('食物已从列表移除')
    }else if(action==='trained'){
      const old=S.records.find(r=>r.kind==='workout'&&r.date===S.selectedDate)
      await saveWorkout(S.selectedDate,b.dataset.trained==='yes'?true:b.dataset.trained==='no'?false:null,old?.revision||0)
      S.records=await records();renderCalendar();toast('健身记录已保存')
    }else if(action==='export-poster')await exportPoster()
    else if(action==='backup'){
      const backup=await createBackup(),ok=await download(JSON.stringify(backup,null,2),'application/json','三餐有数-'+core.today()+'.backup.json')
      if(ok){await db.put('settings',{id:'lastBackupAt',value:Date.now()});toast('已发起备份导出，请确认文件已保存')}
    }else if(action==='csv'){
      const data=await db.snapshot(),type=b.dataset.kind,content=type==='meals'?mealCSV(data):type==='daily'?dailyCSV(data):foodCSV(data)
      await download(content,'text/csv;charset=utf-8','三餐有数-'+type+'-'+core.today()+'.csv')
    }else if(action==='restore'){
      if(!S.imported?.data)throw Error('请先选择并检查备份文件')
      const mode=$('input[name="restore-mode"]:checked').value
      if(!confirm(mode==='replace'?'确认用备份完整替换当前本机记录？建议先导出当前备份。':'确认合并导入？本机已有同编号记录会保留。'))return
      await restore(S.imported.data,mode);S.imported=null;S.importRaw='';await render();toast('记录已导入本机')
    }else if(action==='undo-import'){
      if(!confirm('回到上次导入前的记录？导入之后的新增或修改也会被撤销。'))return
      await undoRestore();S.imported=null;await render();toast('已恢复到导入前')
    }else if(action==='persist'){
      let granted=false
      try{granted=!!(await navigator.storage?.persist?.())}catch{}
      toast(granted?'已获得持久存储许可，仍请定期备份':'系统暂未授予持久存储许可，请添加到主屏幕并定期备份')
    }else if(action==='check-update'){
      if(!navigator.onLine)throw Error('请联网后检查更新；本机记录仍可离线使用。')
      const registration=await navigator.serviceWorker?.getRegistration(new URL('../',import.meta.url).href)
      if(!registration)throw Error('当前地址尚未启用离线缓存，请使用 HTTPS 或本机 localhost。')
      await registration.update();toast('已检查更新，有新版本时顶部会显示提示')
    }else if(action==='reload')await render()
  })
})
document.addEventListener('input',e=>{
  const el=e.target
  if(el.dataset.quantity!==undefined){S.editor.rows[Number(el.dataset.quantity)].input=el.value;draftMeal();recalculate()}
  else if(el.dataset.target){S.target.values[el.dataset.target]=el.value;draft('target',S.target)}
  else if(el.id==='food-name'){S.food.name=el.value;draft('food|'+(S.food.id||'new'),S.food)}
  else if(el.dataset.foodNutrient){S.food.values[el.dataset.foodNutrient]=el.value;draft('food|'+(S.food.id||'new'),S.food)}
  else if(el.id==='library-search'){S.libraryQuery=el.value;filterLibrary()}
})
document.addEventListener('change',async e=>{
  const el=e.target
  if(el.id==='meal-date')go('#/meals?date='+el.value)
  else if(el.id==='workout-month')go('#/workout?month='+el.value)
  else if(el.id==='history-month')go('#/history?month='+el.value)
  else if(el.id==='import-file'){
    try{
      const file=el.files[0];if(!file)return;if(file.size>25*1024*1024)throw Error('备份文件不能超过25MB')
      S.importRaw=await file.text();S.imported=await parseImport(S.importRaw);$('#restore-section').open=true;$('#form-error').textContent='';renderImportPreview()
    }catch(e){S.imported=null;$('#import-preview').innerHTML='';error(e)}
  }else if(el.id==='import-owner'){
    try{S.imported=await parseImport(S.importRaw,el.value);renderImportPreview()}catch(e){error(e)}
  }
})
document.addEventListener('submit',e=>{
  if(!['target-form','food-form'].includes(e.target.id))return
  e.preventDefault()
  run(e.submitter,async()=>{
    if(e.target.id==='target-form'){
      await saveTarget(S.target.values,S.target.date,S.target.revision);S.dirty=false;location.hash='#/home';toast('每日目标已保存')
    }else{
      await saveFood(S.food.id,S.food.name,S.food.values,S.food.revision);S.dirty=false;location.hash='#/foods';toast('食物营养组成已保存')
    }
  })
})
$('#picker-search').addEventListener('input',renderPicker)
$('#picker-list').addEventListener('change',e=>{
  const id=e.target.dataset.pick;if(!id)return
  if(e.target.checked){if(S.selected.size+S.editor.rows.length>=100){e.target.checked=false;toast('每餐最多100种食物');return}S.selected.add(id)}else S.selected.delete(id)
  $('#picker-count').textContent='已选择 '+S.selected.size+' 种食物';$('#confirm-picker').disabled=!S.selected.size
})
$('#close-picker').onclick=()=>$('#food-picker').close()
$('#confirm-picker').onclick=()=>{
  const foods=S.catalog.filter(f=>S.selected.has(f.id)&&!S.editor.rows.some(r=>r.food.id===f.id))
  const first=S.editor.rows.length,recent=usage(S.records,S.catalog).recent
  S.editor.rows.push(...foods.map(f=>({food:clone(f),input:String(suggestedQuantity(f,recent)),useCurrentRatio:true})));$('#food-picker').close();draftMeal();S.activeQuantity=first;renderEditorRows()
  const input=$('[data-quantity="'+first+'"]');if(input){input.focus();input.select();input.closest('.food-row').scrollIntoView({block:'nearest'})}
}
$('#close-poster').onclick=()=>$('#poster-dialog').close()
$('#share-poster').onclick=async()=>{
  if(!S.poster)return
  if(navigator.canShare?.({files:[S.poster.file]})&&navigator.share){try{await navigator.share({files:[S.poster.file],title:'我的健身月历'})}catch(e){if(e.name!=='AbortError')toast('可长按图片保存，或使用下载图片')}}
  else $('#download-poster').click()
}
$('#update-app').onclick=async()=>{
  if(S.busy)return
  try{await S.pendingDraft;S.dirty=false;S.applyingUpdate=true;S.waitingWorker?.postMessage({type:'SKIP_WAITING'})}catch(e){error(e)}
}
document.addEventListener('pointerdown',e=>{if(e.target.closest('.quantity-tools'))e.preventDefault()})
document.addEventListener('focusin',e=>{
  if(e.target.dataset.quantity!==undefined){S.activeQuantity=Number(e.target.dataset.quantity);document.querySelectorAll('.food-row').forEach(row=>row.classList.toggle('quantity-active',Number(row.dataset.index)===S.activeQuantity))}
  keyboardLayout()
})
document.addEventListener('focusout',()=>setTimeout(()=>{
  if(!document.activeElement?.matches('[data-quantity]')&&!document.activeElement?.closest('.quantity-tools')){S.activeQuantity=-1;document.querySelectorAll('.food-row').forEach(row=>row.classList.remove('quantity-active'))}
  keyboardLayout()
},0))
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.dataset.quantity!==undefined){e.preventDefault();const next=$('[data-quantity="'+(Number(e.target.dataset.quantity)+1)+'"]');if(next){next.focus();next.select()}else e.target.blur()}
})
function keyboardLayout(){
  const viewport=window.visualViewport,typing=document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]),textarea'),height=viewport?.height||innerHeight,inset=viewport?Math.max(0,innerHeight-height-viewport.offsetTop):0
  document.documentElement.style.setProperty('--visible-height',height+'px')
  document.documentElement.style.setProperty('--keyboard-inset',typing?inset+'px':'0px')
  document.documentElement.classList.toggle('keyboard-open',!!typing&&inset>120)
}
window.visualViewport?.addEventListener('resize',keyboardLayout)
window.visualViewport?.addEventListener('scroll',keyboardLayout)
window.addEventListener('resize',keyboardLayout)
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',()=>applyTheme(S.theme))
let swReady=false
function connection(){ $('#connection').textContent=swReady?(navigator.onLine?'离线已就绪':'离线使用中'):(navigator.onLine?'正在准备离线使用':'离线缓存未就绪') }
async function setupOffline(){
  if(!('serviceWorker'in navigator)||!window.isSecureContext){$('#connection').textContent='请用 HTTPS 开启离线使用';return}
  try{
    const registration=await navigator.serviceWorker.register(new URL('../sw.js',import.meta.url),{scope:new URL('../',import.meta.url).href,updateViaCache:'none'})
    const waiting=()=>{if(registration.waiting&&navigator.serviceWorker.controller){S.waitingWorker=registration.waiting;$('#update-bar').hidden=false}}
    waiting()
    registration.addEventListener('updatefound',()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')waiting()})})
    await navigator.serviceWorker.ready;swReady=true;connection()
    navigator.serviceWorker.addEventListener('controllerchange',()=>{if(S.applyingUpdate)location.reload()})
  }catch{$('#connection').textContent='离线缓存未完成，请联网重试'}
}
window.addEventListener('online',connection);window.addEventListener('offline',connection)
window.addEventListener('database-blocked',()=>toast('另一个页面正在使用记录，请关闭其他页面后重新打开'))
window.addEventListener('other-tab-changed',()=>{if(S.dirty||S.busy)toast('另一个页面更新了记录，保存前请核对');else render()})
let visibleDay=core.today()
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
    if(core.today()!==visibleDay&&!S.dirty&&!S.busy){visibleDay=core.today();render()}
    if(navigator.onLine)navigator.serviceWorker?.getRegistration().then(r=>r?.update()).catch(()=>{})
  }
})
async function boot(){
  try{
    await initialize();db.enableCrossTab();await render();connection();setupOffline()
    if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{})
  }catch(e){app.innerHTML='<h1>暂时无法打开本机存储</h1><div class="error" role="alert">'+esc(db.storageMessage(e))+'</div><p>请使用 Safari 的普通浏览窗口，并确认系统允许存储网站数据。不要清空已有记录。</p>'}
}
boot()
