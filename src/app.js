import {core,initialize,catalog,records,saveMeal,deleteMeal,saveTarget,saveWorkout,saveFood,deleteFood,saveDraft} from './model.js'
import * as db from './db.js'
import {createBackup,parseImport,summarize,restore,undoRestore,mealCSV,dailyCSV,foodCSV} from './backup.js'
import {drawPoster} from './legacy/poster.js'
import {APP_VERSION} from './version.js'
const $=s=>document.querySelector(s),app=$('#app')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const labels={carbs:'碳水',protein:'蛋白质',fat:'脂肪'}
const S={catalog:[],records:[],view:'',epoch:0,dirty:false,busy:false,pendingDraft:Promise.resolve(),editor:null,food:null,target:null,selected:new Set(),foodQuery:'',foodTab:'all',libraryQuery:'',month:core.today().slice(0,7),selectedDate:core.today(),importRaw:'',imported:null,waitingWorker:null,applyingUpdate:false,poster:null}
const clone=x=>JSON.parse(JSON.stringify(x))
const asset=f=>'./assets/'+f
const foodImage=f=>f.image?'<img class="food-image" src="'+asset(f.id+'.png')+'" alt="">':'<span class="food-symbol" aria-hidden="true">食</span>'
const chev=direction=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="'+(direction==='right'?'m9 5 7 7-7 7':'m15 5-7 7 7 7')+'"/></svg>'
function page(title,subtitle='',back='#/home'){
  return '<a class="back" href="'+back+'">'+chev('left')+'<span>返回'+(back.startsWith('#/meals')?'当日记录':back.startsWith('#/foods')?'食物列表':'首页')+'</span></a><div class="page-heading"><h1>'+esc(title)+'</h1>'+(subtitle?'<p class="subtitle">'+esc(subtitle)+'</p>':'')+'</div><div id="page-error" class="error" role="alert"></div>'
}
function empty(message){return '<div class="empty"><img src="'+asset('empty.png')+'" alt=""><p>'+esc(message)+'</p></div>'}
function macro(t){return '<div class="macros">'+core.keys.map(k=>'<span>'+labels[k]+' '+core.display(t[k])+'g</span>').join('')+'<span>'+core.display(core.energy(t))+' 千卡</span></div>'}
function nutrition(t,target){
  return '<div class="nutrition-grid">'+core.nutritionCards(t,target).map(c=>'<section class="nutrition '+c.key+'"><div class="small">'+c.label+'</div><div class="value">'+c.value+'<span class="unit"> g</span></div><div class="small muted">目标 '+c.target+'g</div><div class="progress"><span style="width:'+c.percent+'%"></span></div><div class="detail '+(c.over?'over':'')+'">'+c.detail+'</div></section>').join('')+'</div>'
}
function footer(){return '<footer class="footer">三餐 · 运动 · 每一天 · '+APP_VERSION+'</footer>'}
function currentGoal(date=core.today()){return core.targetForDate(S.records.filter(r=>r.kind==='target'),date)}
function error(e){const box=$('#form-error')||$('#page-error');if(box){box.textContent=db.storageMessage(e);box.scrollIntoView({block:'nearest'})}else toast(db.storageMessage(e))}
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
  if(S.dirty&&!confirm('当前修改还未保存为正式记录，草稿会保留。确认返回？'))return
  try{await S.pendingDraft}catch{return}
  S.dirty=false
  if(location.hash===hash)await render();else location.hash=hash
}
let previousHash=location.hash
let restoringHash=false
window.addEventListener('hashchange',async()=>{
  if(restoringHash){restoringHash=false;return}
  if(S.dirty){
    if(!confirm('当前修改还未保存为正式记录，草稿会保留。确认离开？')){
      restoringHash=true;location.replace(previousHash||'#/home');return
    }
    try{await S.pendingDraft}catch{restoringHash=true;location.replace(previousHash||'#/home');return}
  }
  S.dirty=false;previousHash=location.hash;await render()
})
window.addEventListener('beforeunload',e=>{if(S.dirty){e.preventDefault();e.returnValue=''}})
function home(){
  const today=core.today(),t=core.dayTotal(S.records.filter(r=>r.kind==='meal'&&r.date===today))
  const entries=[['meals','记录餐饮','每一餐的营养，心里有数','meals.png'],['workout','记录健身','把每一次坚持，留在日历里','workout.png'],['targets','设置每日目标','找到适合自己的每日节奏','targets.png'],['foods','食物营养组成','添加、编辑，管理自己的食物表','']]
  app.innerHTML='<div class="between small muted"><span>'+today.replaceAll('-',' / ')+'</span><span>今天 '+core.display(core.energy(t))+' 千卡</span></div><div class="hero"><p class="eyebrow">把生活，慢慢调成喜欢的样子</p><h1>吃得明白，<br>练得自在。</h1><p class="muted">从认真记录今天开始。</p></div>'+entries.map(([id,title,subtitle,image])=>'<a class="entry" href="#/'+id+'"><div><h2>'+title+'</h2><p>'+subtitle+'</p></div>'+(image?'<img src="'+asset(image)+'" alt="">':'<span class="entry-symbol" aria-hidden="true">＋</span>')+'</a>').join('')+'<div class="home-secondary"><a class="secondary" href="#/history">历史统计</a><a class="secondary" href="#/data">备份与设置</a></div><p class="small muted" style="margin-top:18px">记录只保存在当前设备。定期导出备份，换手机也能继续记录。</p>'+footer()
}
function meals(params){
  const date=core.pastDate(params.get('date')||core.today()),rows=S.records.filter(r=>r.kind==='meal'&&r.date===date),totals=core.dayTotal(rows)
  app.innerHTML=page('当日摄入','三餐与加餐，认真记下每一口。')+'<div class="date-row"><label for="meal-date">记录日期</label><input id="meal-date" type="date" min="2000-01-01" max="'+core.today()+'" value="'+date+'"></div>'+nutrition(totals,currentGoal(date))+'<div class="calories"><div><div class="small muted">当日热量</div><strong>'+core.display(core.energy(totals))+' <span class="small">千卡</span></strong></div><a class="text-button" href="#/targets">调整目标</a></div>'+core.meals.map(m=>{
    const r=rows.find(r=>r.meal===m.id),items=r?.items||[]
    return '<a class="meal-card" href="#/editor?date='+date+'&meal='+m.id+'"><div class="between"><h2>'+m.name+'</h2><span class="badge">'+(items.length?items.length+' 种食物':'去记录')+'</span></div><p class="summary">'+esc(items.length?items.map(i=>i.food.name+' '+core.grams(i.weight)+core.foodUnit(i.food)).join(' · '):m.hint)+'</p>'+(items.length?macro(core.total(items)):'')+'</a>'
  }).join('')+footer()
}
function renderEditorRows(){
  const e=S.editor
  $('#editor-rows').innerHTML=e.rows.length?e.rows.map((row,index)=>{
    const latest=S.catalog.find(f=>f.id===row.food.id)
    const canUpdate=latest&&core.foodUnit(latest)===core.foodUnit(row.food)&&(latest.name!==row.food.name||JSON.stringify(latest.nutrients)!==JSON.stringify(row.food.nutrients))
    return '<section class="panel food-row" data-index="'+index+'"><div class="row">'+foodImage(row.food)+'<div class="food-title"><h3>'+esc(row.food.name)+'</h3><div class="small muted">每 '+(row.food.basis||100)+' '+core.foodUnit(row.food)+'</div></div><button class="remove-food" data-action="remove-row" data-index="'+index+'" aria-label="移除'+esc(row.food.name)+'">×</button></div><label class="quantity-row"><span>'+ (core.foodUnit(row.food)==='克'?'食用克重':'食用数量')+'</span><span class="row"><input aria-label="'+esc(row.food.name)+'数量" data-quantity="'+index+'" inputmode="decimal" type="text" maxlength="10" autocomplete="off" value="'+esc(row.input)+'"><span>'+core.foodUnit(row.food)+'</span></span></label><div class="qty-error" id="qty-error-'+index+'"></div><div id="row-macro-'+index+'"></div>'+(canUpdate?'<button class="text-button" data-action="update-ratio" data-index="'+index+'">使用最新营养组成</button>':'')+'</section>'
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
  $('#meal-total').innerHTML='<h3>这一餐的总摄入</h3>'+macro(core.total(items))
}
async function editor(params,epoch=S.epoch){
  const date=core.pastDate(params.get('date')||core.today()),meal=params.get('meal'),info=core.meals.find(m=>m.id===meal)
  if(!info)throw Error('餐次无效，请返回当日记录')
  const id='meal|'+date+'|'+meal,record=S.records.find(r=>r.id===id),saved=await db.get('drafts',id)
  if(epoch!==S.epoch)return
  S.editor={id,date,meal,revision:record?.revision||0,rows:(record?.items||[]).map(i=>({food:clone(i.food),input:core.grams(i.weight),useCurrentRatio:false}))}
  const usable=saved&&saved.value?.revision===S.editor.revision&&Array.isArray(saved.value.rows)
  if(usable)S.editor.rows=saved.value.rows
  app.innerHTML=page('记录'+info.name,date.replaceAll('-',' / '),'#/meals?date='+date)+(usable?'<div class="notice">已恢复上次的草稿，确认后点击保存这一餐。</div>':saved?'<div class="notice">有一份旧版草稿，本餐已被更新，当前显示最新保存记录。旧草稿仍在完整备份中。</div>':'')+'<div id="editor-rows"></div><button class="outline full" data-action="open-picker">＋ 添加食物</button><div id="meal-total" class="total-strip"></div><div id="form-error" class="error" role="alert"></div><div class="sticky-actions"><a class="secondary" href="#/meals?date='+date+'">取消</a><button class="primary" data-action="save-meal">保存这一餐</button></div>'+(record?.items.length?'<button class="text-button full" data-action="delete-meal">删除整餐</button>':'')
  renderEditorRows()
}
function openPicker(){
  S.selected=new Set();$('#picker-search').value='';renderPicker();$('#food-picker').showModal()
}
function renderPicker(){
  const query=$('#picker-search').value.trim().toLowerCase()
  const foods=S.catalog.filter(f=>!S.editor.rows.some(r=>r.food.id===f.id)&&f.name.toLowerCase().includes(query))
  $('#picker-list').innerHTML=foods.length?foods.map(f=>'<label class="picker-option">'+foodImage(f)+'<span>'+esc(f.name)+'<small>每 '+(f.basis||100)+' '+core.foodUnit(f)+'</small></span><input type="checkbox" data-pick="'+esc(f.id)+'" aria-label="选择'+esc(f.name)+'" '+(S.selected.has(f.id)?'checked':'')+'></label>').join(''):empty('没有匹配的食物')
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
  app.innerHTML=page(initial?'先设定每日目标':'每日营养目标','目标从今天生效，过去日期保持原来的目标。')+'<img class="illustration" src="'+asset('targets.png')+'" alt=""><form id="target-form">'+core.keys.map(k=>'<label class="target-field"><span class="label">'+labels[k]+'<small>每日目标</small></span><input data-target="'+k+'" aria-label="'+labels[k]+'每日目标" inputmode="decimal" maxlength="10" required value="'+esc(S.target.values[k])+'" placeholder="0.0"><span>克</span></label>').join('')+'<p class="notice">可填写 0，最多保留 1 位小数。'+date.replaceAll('-',' / ')+' 起生效。</p><div id="form-error" class="error" role="alert"></div><button type="submit" class="primary full">保存每日目标</button></form>'+(initial?'<a class="secondary full" style="margin-top:14px" href="#/data">从原小程序导入记录</a>':'')
}
function foods(){
  app.innerHTML=page('食物营养组成','食物数据由你决定，修改不会改变已保存的餐饮。')+'<a class="primary full" href="#/food">＋ 添加食物</a><label><span class="sr-only">搜索食物库</span><input class="search-input" id="library-search" type="search" placeholder="搜索食物名称" value="'+esc(S.libraryQuery)+'"></label><div class="tabs" role="group" aria-label="食物分类">'+[['all','全部'],['builtin','内置'],['custom','我添加的']].map(([tab,name])=>'<button data-action="food-tab" data-tab="'+tab+'" class="'+(S.foodTab===tab?'active':'')+'">'+name+'</button>').join('')+'</div><p id="food-count" class="small muted"></p><div id="library-list"></div>'
  filterLibrary()
}
function filterLibrary(){
  const visible=S.catalog.filter(f=>(S.foodTab==='all'||(S.foodTab==='custom'?f.custom:!f.custom))&&f.name.toLowerCase().includes(S.libraryQuery.toLowerCase()))
  $('#food-count').textContent='共 '+visible.length+' 项 · 点击食物编辑或删除'
  $('#library-list').innerHTML=visible.length?visible.map(f=>'<a class="food-list-item" href="#/food?id='+encodeURIComponent(f.id)+'">'+foodImage(f)+'<div class="food-title"><div class="between"><h3>'+esc(f.name)+'</h3><span class="badge">'+(f.custom?'我添加的':'内置')+'</span></div><p class="small muted">每 '+(f.basis||100)+' '+core.foodUnit(f)+'</p><div class="macros">'+core.keys.map(k=>'<span>'+labels[k]+' '+core.grams(f.nutrients[k])+'g</span>').join('')+'</div></div></a>').join(''):empty('没有匹配的食物，可以添加一项。')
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
  app.innerHTML=page('备份与设置','记录留在本机，备份留一份安心。')+'<section class="panel"><h2>我的记录</h2><div class="counts"><span>'+counts.foods+' 项食物</span><span>'+counts.meals+' 餐记录</span><span>'+counts.workouts+' 条健身</span><span>'+counts.targets+' 次目标</span><span>'+counts.drafts+' 份草稿</span></div><p class="small muted">所有数据均保存在当前网站、当前设备的 IndexedDB 中，不会上传。换网址或换手机后，请导入 JSON 备份。</p><p class="small muted" style="margin-top:10px">上次导出备份：'+(last?new Date(last.value).toLocaleString('zh-CN'):'还没有')+'</p><div class="data-actions"><button class="primary" data-action="backup">导出完整 JSON 备份</button><button class="secondary" data-action="persist">'+(persistent?'已获得持久存储许可':'申请保护本机数据')+'</button></div><p class="small muted" style="margin-top:12px">持久存储许可由系统决定。删除网站数据、重置或更换手机仍需依靠备份恢复；请定期保存到“文件”或电脑。</p></section><section class="panel"><h2>恢复或迁移记录</h2><p class="small muted">选择 PWA 的完整 JSON 备份，或原微信云开发 tracker_records 导出的 JSON / JSONL 文件。所有解析都在本机完成。</p><label class="field"><span>选择备份或迁移文件</span><input class="file-input" id="import-file" type="file" accept=".json,.jsonl,.ndjson,application/json"></label><div id="import-preview"></div><div id="form-error" class="error" role="alert"></div>'+(recovery?'<button class="text-button full" data-action="undo-import">撤销上次导入</button>':'')+'</section><section class="panel"><h2>导出为表格</h2><p class="small muted">CSV 适合 Excel 查看；完整恢复请使用上面的 JSON。</p><div class="data-actions"><button class="outline" data-action="csv" data-kind="meals">餐饮明细 CSV</button><button class="outline" data-action="csv" data-kind="daily">每日统计与健身 CSV</button><button class="outline" data-action="csv" data-kind="foods">食物营养组成 CSV</button></div></section><section class="panel"><h2>添加到 iPhone 主屏幕</h2><ol class="install-steps"><li>用 Safari 打开这个网址。</li><li>点“共享”，选择“添加到主屏幕”。</li><li>若显示“作为网页 App 打开”，将它打开，再点“添加”。</li><li>从桌面图标打开，等待顶部显示“离线已就绪”后，即可断网使用。</li></ol><p class="small muted">首次打开和更新需要联网。不需要 App Store、苹果开发者会员或每周重新安装。</p><button class="text-button full" data-action="check-update">检查程序更新</button></section>'+footer()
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
    const [foods,data]=await Promise.all([catalog(),records()])
    if(epoch!==S.epoch)return
    S.catalog=foods;S.records=data
    const [route,query='']=(location.hash.slice(2)||'home').split('?'),params=new URLSearchParams(query)
    S.view=route
    if(route==='home'&&!S.records.some(r=>r.kind==='target')){
      history.replaceState(null,'','#/targets?initial=1');previousHash=location.hash;S.view='targets';await targets(new URLSearchParams('initial=1'))
    }else if(route==='home')home()
    else if(route==='meals')meals(params)
    else if(route==='editor')await editor(params)
    else if(route==='targets')await targets(params)
    else if(route==='foods')foodsView()
    else if(route==='food')await foodForm(params)
    else if(route==='workout')workout(params)
    else if(route==='history')historyView(params)
    else if(route==='data')await dataView()
    else{history.replaceState(null,'','#/home');home()}
    if(epoch===S.epoch){window.scrollTo(0,0);document.title=(app.querySelector('h1')?.textContent||'三餐有数')+' · 三餐有数'}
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
  if(action==='remove-row'){S.editor.rows.splice(Number(b.dataset.index),1);draftMeal();renderEditorRows();return}
  if(action==='update-ratio'){const row=S.editor.rows[Number(b.dataset.index)];row.food=clone(S.catalog.find(f=>f.id===row.food.id));row.useCurrentRatio=true;draftMeal();renderEditorRows();return}
  if(action==='food-tab'){S.foodTab=b.dataset.tab;foods();return}
  if(action==='select-day'){S.selectedDate=b.dataset.date;renderCalendar();return}
  if(action==='month-move'){
    try{const month=core.shiftMonth(S.month,Number(b.dataset.step));if(month<=core.today().slice(0,7)){S.month=month;workout(new URLSearchParams())}}catch(e){toast(e.message)}return
  }
  run(b,async()=>{
    if(action==='save-meal'){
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
      S.importRaw=await file.text();S.imported=await parseImport(S.importRaw);$('#form-error').textContent='';renderImportPreview()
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
  S.editor.rows.push(...foods.map(f=>({food:clone(f),input:'',useCurrentRatio:true})));$('#food-picker').close();draftMeal();renderEditorRows()
}
$('#close-poster').onclick=()=>$('#poster-dialog').close()
$('#share-poster').onclick=async()=>{
  if(!S.poster)return
  if(navigator.canShare?.({files:[S.poster.file]})&&navigator.share){try{await navigator.share({files:[S.poster.file],title:'我的健身月历'})}catch(e){if(e.name!=='AbortError')toast('可长按图片保存，或使用下载图片')}}
  else $('#download-poster').click()
}
$('#update-app').onclick=async()=>{
  if(S.busy)return
  if(S.dirty&&!confirm('先保留编辑草稿，再更新程序？'))return
  try{await S.pendingDraft;S.dirty=false;S.applyingUpdate=true;S.waitingWorker?.postMessage({type:'SKIP_WAITING'})}catch(e){error(e)}
}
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
