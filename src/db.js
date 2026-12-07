const ROOT=new URL('../',import.meta.url)
export const DB_NAME='three-meals-personal:'+ROOT.pathname
export const DB_VERSION=1
const stores=['foods','records','settings','drafts','recovery']
let opening
let channel
export function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
export function openDatabase(){
  if(opening)return opening
  opening=new Promise((resolve,reject)=>{
    const r=indexedDB.open(DB_NAME,DB_VERSION)
    r.onupgradeneeded=()=>{
      const db=r.result
      for(const name of stores)if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:'id'})
      const records=r.transaction.objectStore('records')
      if(!records.indexNames.contains('date'))records.createIndex('date','date')
      if(!records.indexNames.contains('kind'))records.createIndex('kind','kind')
    }
    r.onerror=()=>{opening=null;reject(r.error)}
    r.onblocked=()=>window.dispatchEvent(new CustomEvent('database-blocked'))
    r.onsuccess=()=>{
      const db=r.result
      db.onversionchange=()=>{db.close();opening=null;window.dispatchEvent(new CustomEvent('database-blocked'))}
      resolve(db)
    }
  })
  return opening
}
export async function transaction(names,mode,operation){
  const db=await openDatabase()
  const tx=db.transaction(names,mode)
  const completed=new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('保存中断，原数据未改变'));tx.onerror=()=>{}})
  // Attach immediately: an aborted transaction must never produce an unhandled rejection.
  completed.catch(()=>{})
  let result
  try{result=await operation(Object.fromEntries(names.map(n=>[n,tx.objectStore(n)])),tx)}
  catch(error){try{tx.abort()}catch{};await completed.catch(()=>{});throw error}
  await completed
  if(mode==='readwrite'){
    window.dispatchEvent(new CustomEvent('records-changed'))
    channel?.postMessage('changed')
  }
  return result
}
export function all(name){return transaction([name],'readonly',s=>request(s[name].getAll()))}
export function get(name,id){return transaction([name],'readonly',s=>request(s[name].get(id)))}
export function put(name,value){return transaction([name],'readwrite',s=>request(s[name].put(value)))}
export function remove(name,id){return transaction([name],'readwrite',s=>request(s[name].delete(id)))}
export async function snapshot(){
  const names=['foods','records','settings','drafts']
  return transaction(names,'readonly',async s=>Object.fromEntries(await Promise.all(names.map(async name=>[name,await request(s[name].getAll())]))))
}
export function enableCrossTab(){
  if('BroadcastChannel'in window){channel=new BroadcastChannel(DB_NAME);channel.onmessage=()=>window.dispatchEvent(new CustomEvent('other-tab-changed'))}
}
export function storageMessage(e){
  if(e?.name==='QuotaExceededError')return '本机可用存储不足，未保存。请先导出备份，再释放手机空间后重试。'
  return e?.message||'本机记录未能保存，请保留输入后重试。'
}
