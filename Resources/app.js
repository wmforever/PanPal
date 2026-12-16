'use strict'
const $=s=>document.querySelector(s), E=Engine
const path={
 study:'M12 6Q7 2 2 5v14q5-3 10 0 5-3 10 0V5q-5-3-10 1v13',
 wallet:'M20 8V5H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16V9H5L3 7m18 6h-5v3h5',
 pin:'M8 3h8l-1 8 4 4v1H5v-1l4-4-1-8ZM12 16v6',
 radar:'M20.6 7A10 10 0 1 1 17 3.4M17 10a5.4 5.4 0 1 1-3-3M12 12l8.5-8.5M13.3 12a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0',
 stars:'M10 4c1 5 2.5 7 8 8-5.5 1-7 3-8 8-1-5-2.5-7-8-8 5.5-1 7-3 8-8ZM19 2v6m-3-3h6m-2 12v4m-2-2h4',
 board:'M4 18l6-7 4 4 7-10m-7 0h7v7M4 5v5M2 7.5h4',
 setting:'M3 6h5m4 0h9M3 18h10m4 0h4M10 3v6m5 6v6',
 close:'M5 12h14', x:'M6 6l12 12M6 18L18 6',
 refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
 list:'M4 19V5m0 14h16M7 14l5-5 3 3 6-7',
 chart:'M5 4v16M2.5 8h5v7h-5zM12 2v16M9.5 6h5v5h-5zM19 8v14m-2.5-10h5v6h-5z',
 bell:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 20a2.5 2.5 0 0 0 4 0',
 log:'M4 8a9 9 0 1 1 0 8M4 4v5h5m3-2v6l3 2',
 plus:'M5 12h14M12 5v14',arrow:'M9 5l7 7-7 7',trash:'M4 6h16M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7'
}
const icon=k=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+path[k]+'"/></svg>'
for(const k of ['setting','close','refresh'])$('#'+k).innerHTML=icon(k)
$('#setting').title='设置';$('#close').title='收起面板'
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const send=(type,fields={})=>window.webkit.messageHandlers.app.postMessage({type,...fields})
window.onerror=(text,file,line)=>send('log',{text:text+' '+line})
let seq=0,requests={}
function ask(type,ids){return new Promise(resolve=>{const token=++seq;requests[token]=resolve;send(type,{ids,token})})}
function answer(token,raw){requests[token]?.(raw);delete requests[token]}
const indices=['sh000001','sz399001','sz399006'], names=['上证指数','深证成指','创业板指']
const defaults={trades:[],holdings:{},radarMemory:{},pinned:null,ids:['sh600900','sz000001','sh600519','sz002199'],names:{},rules:[],logs:[],on:true,seconds:15,rotate:true}
let state,quotes={},bars={},failed=new Set(),tab=0,selected,busy=false,next=0,checked='',error='',smoke=false
let toastTimer,noteUntil=0,rotation=0,cursor=0,editing=-1,draft=null
function save(){send('save',{state:JSON.stringify(state)})}
function toast(text){clearTimeout(toastTimer);$('#toast').textContent=text;$('#toast').className='show';toastTimer=setTimeout(()=>$('#toast').className='',2600)}
function changeZoom(step){send('zoom',{step})}
function zoomLevel(percent){
  $('#percent').textContent=percent+'%'
  $('#smaller').disabled=percent<=70
  $('#larger').disabled=percent>=160
}
function start(raw,testing,once=false,reports=""){
  smoke=testing
  try{state={...defaults,...JSON.parse(raw||'{}')}}catch{state={...defaults};toast('设置读取失败，已使用默认自选')}
  if(testing)state.backupDaily=true
  if(!state.ids.includes(state.pinned))state.pinned=null
  state.radar={...Stats.radarDefaults,...state.radar}
  initArchive(reports,testing)
  initResearch();initPaper()
  selected=watchOrder()[0]
  send('monitor',{on:state.on})
  render();refresh()
  if(once)launchReview()
}
function tick(){
  if(!state)return
  const now=Date.now()
  if(state.on){archiveTick(now);researchTick(now)}
  if(tab===4&&state.on&&!review.busy&&now-review.updated>=60000&&(E.clock().open||review.calendar!==E.clock().date||review.view?.pool.partial&&!intradayPool(review.day)))loadReview()
  if(state.on&&E.clock().open&&now>=next&&!busy)refresh()
  if(now>noteUntil&&now>=rotation&&(!busy||rotation))rotate()
}
function toggleMonitor(){state.on=!state.on;save();send('monitor',{on:state.on});render();if(state.on)refresh(true);else say('盯盘已暂停',3000)}
function say(text,ms){send('say',{text});noteUntil=Date.now()+ms;rotation=noteUntil}
function rotate(){
  const ids=watchOrder().filter(id=>quotes[id]&&!failed.has(id))
  if(!state.rotate||!state.on){say('',10000);return}
  if(!ids.length){say(state.ids.length?'暂时没有新报价':'点击我，添加自选股',10000);return}
  const id=ids[cursor++%ids.length],q=quotes[id]
  say(q.name+'   '+fmt(q.price)+'  '+pct(q.pct)+'\n'+(E.live(q)?'行情更新  ':q.date.slice(5)+' 快照  ')+q.time,10000)
}
const historyRetry=new Map()
async function history(id,force=false){
  const date=E.clock().date
  if(bars[id]?.date===date||!force&&historyRetry.get(id)>Date.now())return
  historyRetry.set(id,Date.now()+300000)
  try{
    const info=await dailyInfo(id,force)
    const rows=info.qfqday?.length?info.qfqday:info.day
    if(Array.isArray(rows)&&rows.length)bars[id]={date,rows,backup:!!info.backup,adjusted:!!info.qfqday?.length}
  }catch{}
}
function points(id){
  const q=quotes[id]
  if(!q)return []
  const rows=bars[id]?.date===E.clock().date ? bars[id].rows:[]
  // Never mix a new quote with a stale series on a missing trading day.
  const data=E.series(rows,q)
  const prev=data.at(-2)
  if(prev&&Math.abs(prev.price-q.prev)>Math.max(0.015,q.prev*0.001))return [q]
  return data
}
function evaluate(bubbleBusy=false){
  if(!state.on)return
  let alerts=[]
  for(const r of state.rules){
    if(r.quick||failed.has(r.id)||!E.check(r,points(r.id)))continue
    const q=quotes[r.id],text=E.summary(r)
    const item={time:q.date+' '+q.time,name:q.name,text,price:fmt(q.price)+'  '+pct(q.pct)}
    alerts.push(item)
    state.logs.unshift(item)
  }
  state.logs=state.logs.slice(0,120)
  if(alerts.length&&!bubbleBusy){
    const first=alerts[0]
    say(first.name+'  '+first.price+'\n'+first.text+(alerts.length>1?' 等 '+alerts.length+' 条':''),15000)
  }
  return alerts.length
}
async function refresh(manual=false){
  if(busy){if(manual)toast('正在更新行情');return}
  busy=true;bar()
  try{
    const signals=await paperSymbols()
    const held=Object.values(state.books).flatMap(a=>Object.keys(a.positions))
    const ids=[...new Set([...indices,...tracked(),...held,...Object.values(signals).flat()])]
    const batches=Array.from({length:Math.ceil(ids.length/40)},(_,i)=>ids.slice(i*40,i*40+40))
    const parsed=E.parse((await Promise.all(batches.map(batch=>ask('quote',batch)))).join('\n'))
    failed=new Set(ids.filter(id=>!parsed[id]))
    Object.assign(quotes,parsed)
    const priceBubble=checkPrices(parsed)
    updatePriceForm()
    paperScan(parsed,signals)
    if(tab===1&&remoteK(chartMode)&&selected)requestK(selected,chartMode,manual)
    for(const id of state.ids)if(quotes[id])state.names[id]=quotes[id].name
    const good=ids.filter(id=>parsed[id])
    error=good.length===0?'行情连接失败':failed.size?'部分报价缺失':''
    if(good.length)checked=good.map(id=>parsed[id].date+' '+parsed[id].time).sort().at(-1)
    render()
    const list=tracked().filter(id=>parsed[id])
    const minuteJob=refreshMinutes(list,manual)
    await Promise.all(Array.from({length:Math.min(5,list.length)},async()=>{while(list.length)await history(list.shift(),manual)}))
    const alerts=evaluate(priceBubble);await minuteJob;scanRadar(priceBubble||alerts);save()
    if(!rotation||Date.now()>noteUntil)rotate()
    if(manual)toast(error||'已更新行情')
  }finally{
    busy=false;next=Date.now()+state.seconds*1000;render()
    if(draft)trial()
    if(smoke){await loadReview();if(review.dates[1])await Promise.all([poolFor(review.dates[1],true),poolFor(review.dates[2])]);send('log',{text:JSON.stringify([checked,Object.keys(quotes),points(selected).length])});send('done');smoke=false}
  }
}
const fmt=v=>Number.isFinite(v)?v.toFixed(2):'—',pct=v=>Number.isFinite(v)?(v>0?'+':'')+fmt(v)+'%':'—',tone=v=>v>0?'up':v<0?'down':''
const name=id=>esc(quotes[id]?.name||state.names[id]||id)
const toggle=(on,fn)=>'<button class="switch '+(on?'on':'')+'" role="switch" aria-checked="'+on+'" onclick="'+fn+'"></button>'
const idText=id=>id.slice(0,2).toUpperCase()+' '+id.slice(2)
function bar(){
  $('#monitor').innerHTML=toggle(state.on,'toggleMonitor()')+(state.on?'监控中':'已暂停')
  const t=E.clock()
  const recent=Object.values(quotes).some(q=>E.live(q)&&!failed.has(q.id))
  const status=$('#status')
  status.textContent='腾讯行情 · '+(error||((busy?'更新中 ':!t.open?'盘外快照 ':!recent?'快照 ':'报价 ')+(checked.startsWith(t.date)?checked.slice(11):checked.slice(5))))
  if(tab===4)status.textContent=review.busy?'涨停池更新中':'东方财富 · 涨停池 '+(review.view?.day||'待更新')
  if(isArchive())status.textContent=archive.busy?'正在核对推演…':'推演记录 · 本机保存'
  status.title=status.textContent+'　'+(tab===4?'评分由本机计算':isArchive()?'东方财富和腾讯行情':'行情数据可能延迟')
  $('#refresh').title=isArchive()?'核对推演记录':'立即刷新'
  $('#refresh svg').classList.toggle('spin',tab===4?review.busy:isArchive()?archive.busy:busy)
}
function refreshPage(){
  if(tab===4)return loadReview(true)
  if(isArchive())return syncArchive()
  return refresh(true)
}
// Keep each section's last page in memory while the panel is open.
const sections=[
  {label:'行情',icon:'chart',pages:[[0,'自选',home],[5,'持仓',positionsPage],[1,'指标',detail],[17,'流水',tradeHistoryPage]]},
  {label:'雷达',icon:'radar',pages:[[6,'实时异动',radarPage],[7,'异动记录',()=>logs(true)]]},
  {label:'推演',icon:'stars',pages:[[4,'明日推演',boardPage],[3,'推演历史',()=>recordPage('ai')],[9,'规则对照',()=>recordPage('rules')]]},
  {label:'投研',icon:'study',pages:[[10,'早报与复盘',briefPage],[11,'持仓诊断',diagnosisPage],[12,'多角色',debatePage],[13,'报告',reportPage]]},
  {label:'模拟',icon:'wallet',pages:[[14,'模拟持仓',paperPage],[15,'成交记录',fillsPage],[16,'策略对比',performancePage]]},
  {label:'提醒',icon:'bell',pages:[[2,'提醒规则',rules],[8,'触发记录',()=>logs(false)]]}
]
const pages=new Map()
const mainNav=$('#mainNav'),subNav=$('#subNav')
for(const group of sections){
  group.current=group.pages[0][0]
  const button=document.createElement('button')
  button.innerHTML=icon(group.icon)+'<span>'+group.label+'</span>'
  button.onclick=()=>go(pages.get(tab).group===group?group.pages[0][0]:group.current)
  mainNav.append(button)
  group.button=button
  for(const [id,label,view] of group.pages)pages.set(id,{label,view,group})
}
function updateNavigation(){
  const {group}=pages.get(tab)
  group.current=tab
  if(subNav.dataset.group!==group.label){
    subNav.dataset.group=group.label
    subNav.setAttribute('aria-label',group.label+'页面')
    subNav.replaceChildren(...group.pages.map(([id,label])=>{
      const button=document.createElement('button')
      button.textContent=label
      button.dataset.page=id
      button.onclick=()=>go(id)
      return button
    }))
    mainNav.querySelector('[aria-current]')?.removeAttribute('aria-current')
    group.button.setAttribute('aria-current','true')
  }
  const selected=subNav.querySelector('[aria-current]')
  if(selected?.dataset.page!==String(tab)){
    selected?.removeAttribute('aria-current')
    subNav.querySelector('[data-page="'+tab+'"]').setAttribute('aria-current','page')
  }
}
function go(i){
  Pickers.close(false)
  if(i!==tab&&[3,9].includes(i))archive.count=12
  tab=i
  render()
  $('main').scrollTop=0
  if(i===1&&remoteK(chartMode))requestK(selected,chartMode)
  if(i===4)loadReview()
}
function render(){
  bar()
  updateStockComparison()
  updateNavigation()
  const main=$('main'),pos=main.scrollTop
  if(Pickers.defer(main))return
  main.innerHTML=pages.get(tab).view()
  Pickers.enhance(main)
  main.scrollTop=pos
}
function empty(text,button,fn){return '<div class="empty"><img src="'+buddy.id+'.svg"><p>'+text+'</p>'+(button?'<button class="primary big" onclick="'+fn+'">'+button+'</button>':'')+'</div>'}
function watchOrder(){
  const pin=state.pinned
  return pin&&state.ids.includes(pin)?[pin,...state.ids.filter(id=>id!==pin)]:state.ids
}
function pinStock(id,inManager=false){
  if(!state.ids.includes(id))return
  state.pinned=state.pinned===id?null:id
  cursor=0;save();render()
  if(inManager){manage();$('article').scrollTop=0}
  if(state.pinned)$('main').scrollTop=0
  toast(state.pinned?'已置顶 '+(state.names[id]||id):'已取消置顶')
}
function home(){
  const market=indices.map((id,i)=>{
    const q=quotes[id]
    return '<div class="market"><span class="dim">'+names[i]+(failed.has(id)?' · 旧':'')+'</span><b>'+readable(q?.price)+'</b><strong class="'+tone(q?.pct)+'">'+pct(q?.pct)+'</strong></div>'
  }).join('')
  const cards=watchOrder().map(id=>{
    const i=state.ids.indexOf(id),pinned=state.pinned===id
    const q=quotes[id],warn=failed.has(id)?'缺失':q&&!E.live(q)?q.date.slice(5):''
    const pin=`<button class="pinStock" aria-pressed="${pinned}" title="${pinned?'取消置顶':'置顶'}" aria-label="${pinned?'取消置顶':'置顶'} ${name(id)}" onclick="event.stopPropagation();pinStock('${id}')">${icon('pin')}</button>`
    return '<div class="cell '+(pinned?'pinned':'')+'" onclick="selectStock('+i+')">'+pin+'<div class="name"><h4>'+name(id)+'</h4><small>'+idText(id)+(warn?' · '+warn:'')+'</small></div>'+spark(id)+'<span class="price">'+readable(q?.price)+'</span><span class="badge '+tone(q?.pct)+'">'+pct(q?.pct)+'</span><button class="deleteStock" title="移除自选" onclick="event.stopPropagation();removeStock('+i+')">移除</button></div>'
  }).join('')
  return '<div class="row">'+market+'</div><div class="spread section"><h3>我的自选<span class="num">'+state.ids.length+' 只</span></h3><button class="link" onclick="addStock()">'+icon('plus')+'添加自选</button></div>'+(cards?'<div class="card">'+cards+'</div><div class="row mt"><i></i><button class="link" onclick="manage()">管理自选</button></div>':empty('暂无自选股','添加自选','addStock()'))
}
function selectStock(i){offset=0;chartMode='minute';selected=state.ids[i];go(1)}
function options(id){return watchOrder().map(k=>'<option value="'+k+'" '+(id===k?'selected':'')+'>'+name(k)+' · '+k.toUpperCase()+'</option>').join('')}
function detail(){
  if(!selected)return empty('还没有自选股','添加自选','addStock()')
  const data=points(selected),q=data.at(-1)
  const top='<div class="spread mb"><select style="max-width:55%" onchange="selected=this.value;this.blur();switchChart(chartMode)">'+options(selected)+'</select><div class="row"><button id="aiButton" onclick="analysis()">✦ AI 分析</button><button class="link" id="quickStock" onclick="quickPrice()">设提醒</button></div></div>'
  if(!q)return top+'<p>暂无行情</p>'
  const body=chartMode==='minute'?minuteChart(q):chartMode==='five'?fiveChart(q):candlesChart(q,data)
  return top+'<div class="card pad stockChart"><div class="spread"><h2 class="'+tone(q.pct)+'">'+readable(q.price)+'　'+pct(q.pct)+'</h2><small>'+(failed.has(selected)?'旧报价 ':E.live(q)?'':'快照 ')+q.date.slice(5)+' '+q.time+'</small></div>'+chartHeader()+body+'</div><div class="stat">'+['open','high','low','ma10','ma60','rsi'].map((k,i)=>'<div><small>'+['今开','最高','最低','日 MA 10','日 MA 60','日 RSI 6'][i]+'</small><b>'+(i<3?readable(q[k]):fmt(q[k]))+'</b></div>').join('')+'</div>'+technicalPanel(data)
}
function rules(){
  const rows=state.rules.map((r,i)=>{
    if(r.quick)return priceRuleCard(r,i)
    const hit=E.test(r,points(r.id))
    return '<div class="card mb rule"><div class="spread"><h4>'+name(r.id)+'</h4>'+toggle(r.on,'flip('+i+')')+'</div><p>'+esc(E.summary(r))+'</p><div class="action"><small>'+(failed.has(r.id)||hit==null?'数据不足':hit?'最新快照满足':'最新快照未满足')+'</small><i></i><button onclick="edit('+i+')">试算 / 编辑</button><button class="danger" onclick="removeRule('+i+')">删除</button></div></div>'
  }).join('')
  return '<div class="spread mb"><h3>条件提醒<span class="num">'+state.rules.length+' 条</span></h3><div class="row"><button class="link" onclick="edit()">组合条件</button><button id="quickNew" class="primary" onclick="quickPrice()">＋ 价格提醒</button></div></div>'+(rows||empty('暂无提醒规则','设置价格提醒','quickPrice()'))
}
function logs(radar){
  const entries=state.logs.filter(l=>!!l.radar===radar)
  const title=radar?'异动记录':'触发记录'
  const top='<div class="spread mb"><h3>'+title+'<span class="num">'+entries.length+' 条</span></h3><small>异动与提醒共保留最近 120 条</small></div>'
  const cards=entries.map(l=>'<div class="card pad mb"><div class="spread"><h4>'+esc(l.name)+'</h4><small>'+esc(l.time)+'</small></div><p>'+esc(l.text)+'</p><b>'+esc(l.price)+'</b></div>').join('')
  return top+(cards||empty('暂无'+title,radar?'查看实时异动':'查看提醒规则',radar?'go(6)':'go(2)'))
}
function modal(title,html,tools=''){
  Pickers.close(false)
  $('article').innerHTML='<div class="spread"><h2>'+title+'</h2>'+tools+'<button onclick="dismiss()">'+icon('x')+'</button></div>'+html
  Pickers.enhance($('article'))
  $('#shade').className='visible'
}
function dismiss(){if(isReading())send('reader',{expanded:false});Pickers.close(false);$('#shade').className='';$('article').innerHTML='';draft=null;render()}
$('#shade').onclick=e=>{if(e.target===$('#shade'))dismiss()}
document.onkeydown=e=>{
  if(e.key==='Escape')$('#shade').className?dismiss():send('hide')
}
let searchTimer,searchVersion=0
function addStock(position=false){
  modal(position?'查找持仓股票':'添加自选',`<form onsubmit="add(event)">
    <div class="row"><input id="code" placeholder="名称、拼音首字母或代码" maxlength="30" autocomplete="off" spellcheck="false"><button class="primary big">搜索</button></div>
    <p class="hint">同码证券请核对市场。</p>
    <div id="err"></div></form><div id="suggestions"></div>`)
  const input=$('#code')
  if(position)input.dataset.position=position==='buy'?'buy':'yes'
  function schedule(e){
    clearTimeout(searchTimer);searchVersion++
    $('#suggestions').innerHTML='';$('#err').textContent=''
    if(!e.isComposing&&input.value.trim())searchTimer=setTimeout(()=>lookup(input),280)
  }
  input.oninput=schedule;input.oncompositionend=schedule;input.focus()
}
async function lookup(input){
  if(!input.isConnected)return []
  const keyword=input.value.trim().replace(/\s+/g,''),version=++searchVersion
  $('#err').textContent=''
  if(!keyword){$('#err').textContent='请输入名称或代码';return []}
  const box=$('#suggestions')
  box.innerHTML='<p>搜索中…</p>'
  const direct=E.code(keyword)
  const raw=await ask('search',[keyword.toLowerCase()])
  if(!input.isConnected||searchVersion!==version)return []
  const list=MarketData.suggestions(raw).filter(x=>!direct||x.id.slice(2)===direct.slice(2)&&(!/^[a-z]/i.test(keyword)||x.id===direct))
  if(direct&&!list.some(x=>x.id===direct))list.push({id:direct,name:'按代码查找'})
  $('#err').textContent=list.length?'':raw?'未匹配沪深京证券，请换个关键词':'搜索暂时不可用，可输入完整代码'
  box.innerHTML=list.map(({id,name})=>`<div class="line"><h4>${esc(name)}</h4><small>${idText(id)}</small><i></i>${!input.dataset.position&&state.ids.includes(id)?'<span class="tag">已添加</span>':`<button class="link" data-code="${id}" onclick="addById(this.dataset.code)">${input.dataset.position?'选择':'＋ 添加'}</button>`}</div>`).join('')
  return list
}
async function add(event){
  event.preventDefault();clearTimeout(searchTimer)
  await lookup($('#code'))
}
async function addById(id){
  const input=$('#code'),err=$('#err'),btn=$('form button')
  if(!input||input.disabled||E.code(id)!==id)return
  if(!input.dataset.position&&state.ids.includes(id)){err.textContent='已经在自选里了';return}
  if(!input.dataset.position&&state.ids.length>=36){err.textContent='最多支持 36 只自选';return}
  clearTimeout(searchTimer);searchVersion++
  input.disabled=btn.disabled=true;btn.textContent='添加中…'
  const raw=await ask('quote',[id]),q=E.parse(raw)[id]
  if(!err.isConnected)return
  if(!q){err.textContent='未获取报价，请检查代码或网络';input.disabled=btn.disabled=false;btn.textContent='搜索';return}
  if(input.dataset.position){
    if(q.kind==='ZS'||indices.includes(id)){err.textContent='指数不能录入持仓';input.disabled=btn.disabled=false;btn.textContent='搜索';return}
    quotes[id]=q;failed.delete(id)
    if(input.dataset.position==='buy')tradeForm('buy',id)
    else positionEditor(id,!!state.holdings[id])
    return
  }
  state.ids.unshift(id);state.names[id]=q.name;quotes[id]=q;selected=id;failed.delete(id)
  save();dismiss();go(0);toast('已添加 '+q.name)
  await Promise.all([history(id),fetchMinutes(id)]);render()
}
function manage(){
  modal('管理自选',watchOrder().map(id=>`<div class="line"><h4>${name(id)}</h4><small>${idText(id)}</small><i></i>
    <button class="link managePin" onclick="pinStock('${id}',true)">${id===state.pinned?'取消置顶':'置顶'}</button>
    <button class="danger" onclick="removeStock(${state.ids.indexOf(id)})">移除</button></div>`).join(''))
}
function confirmBox(text,fn){modal('确认删除',text+'<div class="row mt"><button class="wide alt big" onclick="dismiss()">取消</button><button class="wide alt big danger" id="confirm">确认移除</button></div>');$('#confirm').onclick=()=>{fn();save();dismiss()}}
function removeStock(i){
  const id=state.ids[i]
  const n=state.rules.filter(r=>r.id===id).length
  confirmBox('从自选移除 '+name(id)+'（'+idText(id)+'）？'+(state.holdings[id]?'<p>保留持仓并继续跟踪报价。</p>':'')+(n?'<p>同时删除该股的 '+n+' 条提醒。</p>':''),()=>{
    state.ids.splice(i,1);state.rules=state.rules.filter(r=>r.id!==id);delete state.names[id];dayInputs.delete(id);ai.results.delete(id);ai.questions.delete(id)
    if(!state.holdings[id]){minutesCache.delete(id);delete state.radarMemory[id]}
    if(id===state.pinned)state.pinned=null
    if(id===selected)selected=watchOrder()[0]
    rotate()
  })
}
function flip(i){
  const r=state.rules[i]
  if(r.quick)PriceAlerts.flip(r)
  else{r.on=!r.on;r.active=false}
  save();render();if(r.on&&state.on)refresh()
}
function removeRule(i){confirmBox('移除 '+name(state.rules[i].id)+' 的这条提醒？',()=>state.rules.splice(i,1))}
function part(){return {key:'pct',op:'ge',value:3}}
function edit(i=-1){
  if(!state.ids.length){addStock();return}
  editing=i;draft=i<0?{id:selected||state.ids[0],parts:[part()],any:false,on:true}:JSON.parse(JSON.stringify(state.rules[i]))
  editor()
}
function choices(dict,value){return Object.keys(dict).map(k=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+dict[k]+'</option>').join('')}
function switchToPrice(){
  const id=draft.id
  draft=null
  quickPrice(id)
}
function editor(){
  const fields=draft.parts.map((c,i)=>'<div class="row mt"><select onchange="changeKey('+i+',this.value)">'+choices(E.labels,c.key)+'</select><select onchange="draft.parts['+i+'].op=this.value;trial()">'+choices(E.symbols,c.op)+'</select>'+(E.compare[c.key]?'<small>'+(c.key==='dif'?'DIF 与 DEA':'股价与指标')+'</small>':'<input type="number" step="any" value="'+c.value+'" oninput="draft.parts['+i+'].value=this.valueAsNumber;trial()">'+(c.key==='pct'?'%':''))+(i?'<button onclick="draft.parts.pop();editor()">'+icon('x')+'</button>':'')+'</div>').join('')
  modal(editing<0?'新建提醒':'编辑提醒',(editing<0?'<button class="link wide mb" onclick="switchToPrice()">切换到快捷价格提醒 ›</button>':'')+'<select class="wide" onchange="draft.id=this.value;trial()">'+options(draft.id)+'</select>'+fields+'<div class="row mt mb">'+(draft.parts.length===1?'<button class="link" onclick="draft.parts.push({key:&quot;rsi&quot;,op:&quot;le&quot;,value:30});editor()">'+icon('plus')+'添加组合条件</button>':'<div class="segment wide"><button class="'+(!draft.any?'selected':'')+'" onclick="draft.any=false;editor()">同时满足</button><button class="'+(draft.any?'selected':'')+'" onclick="draft.any=true;editor()">任一满足</button></div>')+'</div><div id="trial"></div><p class="hint">试算按日线逐日判断，包含当日最新报价。上穿、下穿与上一交易日比较。试算不会触发提醒。</p><button class="primary wide big mt" id="saveRule" onclick="commit()">保存提醒</button>')
  trial()
}
function changeKey(i,key){
  draft.parts[i]={key,op:E.compare[key]?'up':key==='rsi'?'le':'ge',value:key==='price'?quotes[draft.id]?.price||1:key==='pct'?3:key==='k'?80:30}
  editor()
}
function trial(){
  const invalid=draft.parts.some(c=>!Number.isFinite(c.value)||Math.abs(c.value)>1000000||(c.key==='price'&&c.value<=0)||(['rsi','k'].includes(c.key)&&(c.value<0||c.value>100)))
  $('#saveRule').disabled=invalid
  if(invalid){$('#trial').textContent='请检查阈值，价格须大于 0，RSI 和 K 范围为 0 到 100。';return}
  const data=points(draft.id),hit=E.test(draft,data),from=Math.max(0,data.length-60),dates=[]
  let total=0
  for(let i=from;i<data.length;i++){const v=E.test(draft,data,i);if(v!==null)total++;if(v)dates.push(data[i].date.slice(5))}
  $('#trial').innerHTML='<div class="spread"><b>历史试算</b><span class="tag">'+(failed.has(draft.id)||hit==null?'数据不足':hit?'最新满足':'最新未满足')+'</span></div><div class="mt">'+esc(E.summary(draft))+'</div><small>'+(total?'最近 '+total+' 个有效交易日内满足 '+dates.length+' 天':'暂无可用日线')+'</small>'+(dates.length?'<small>最近触发日　'+dates.slice(-5).join('　')+'</small>':'')
}
function commit(){
  const r={id:draft.id,parts:draft.parts,any:draft.any,on:draft.on}
  if(editing<0)state.rules.unshift(r);else state.rules[editing]=r
  save();dismiss();go(2);toast(state.on&&r.on?'提醒已保存':'已保存，当前监控或规则未开启');refresh()
}
function toggleBackup(){
  state.backupDaily=!state.backupDaily
  dailyRequests.clear();historyRetry.clear()
  for(const [id,data] of Object.entries(bars))if(data.backup)delete bars[id]
  kCache.clear()
  save();settings();render()
  if(!busy)refresh(true)
}
function settings(){
  modal('盯盘设置',petEntry()+globalAIEntry()+'<div class="line"><h4>交易时段刷新间隔</h4><i></i><select onchange="state.seconds=+this.value;next=0;save()">'+choices({10:'10 秒',15:'15 秒',30:'30 秒',60:'60 秒'},String(state.seconds))+'</select></div><div class="line"><h4>宠物轮播自选报价</h4><i></i>'+toggle(state.rotate,'state.rotate=!state.rotate;save();rotate();settings()')+'</div><div class="line"><h4>备用日线 · 新浪财经</h4><i></i>'+toggle(!!state.backupDaily,'toggleBackup()')+'</div><p class="hint">开启后，腾讯日线不可用时向新浪发送所查证券代码。备用日线未复权，除权除息会影响指标和历史统计。</p><p class="hint">按北京时间工作日 09:30–11:30、13:00–15:00 检查。仅当交易时段报价在两分钟内更新才触发提醒。休市、断网或电脑休眠期间可能错过信号。</p><p class="hint">自选、持仓和提醒保存在本机。查询行情和搜索时会向腾讯发送代码或搜索词。</p><p class="hint">小盘友 2.6.0 · 仅供行情观察，数据可能延迟。</p><button class="wide big alt mt" onclick="send(&quot;quit&quot;)">退出小盘友</button>')
}
function preview(i){
  if(i===37){openCompanions();return}
  if(i>=21){
    if(i!==31)dismiss()
    if(i>=34){
      const id=selected,q=quotes[id]
      if(!q)return
      const day=E.clock().date
      if(i===34){
        state.holdings[id]={qty:700,cost:30.126,added:0,entry:0,name:q.name,day}
        go(5);tradeForm('sell',id)
        $('#tradeQty').value=300;$('#tradePrice').value=30.75
        $('#tradePrice').dispatchEvent(new Event('input',{bubbles:true}))
      }
      if(i===35){
        const rec={id,name:q.name,day,prev:q.prev,qty:300}
        Ledger.record(state,{...rec,side:'sell',price:30.75},day)
        Ledger.record(state,{...rec,side:'buy',price:30.58},day)
        openTrades()
      }
      if(i===36){go(5);state.holdings={};state.trades=[]}
      return
    }
    if(i===33){
      go(5);quickPrice(selected)
      const q=quotes[selected]
      if(q){
        $('#price-ge').value=(q.price*1.03).toFixed(2);targetChanged('ge')
        $('#price-le').value=(q.price*.97).toFixed(2);targetChanged('le')
      }
      return
    }
    if(i>=30){
      go(5)
      const q=quotes[selected]
      if(!q)return
      if(i===30){
        const item={id:q.id,name:q.name,price:q.price,time:q.date+' '+q.time,model:'演示 · 模拟回包',question:'分时波动和均价线怎么看？',profile:profileKey(),parent:null}
        rememberStock(item,JSON.stringify({核心结论:'先对照分时与均价线的位置，再看最近两个时段的成交量是否同步变化。',判断依据:'分时价格反映最新成交，VWAP 反映当日累计成交均价。可在分时量价图中核对两者的距离。',多周期信号:'5 分钟和 15 分钟采用已结束的 K 线，日线在收盘前仍可能变化。',走强条件:'价格回到均价线上方，同时成交量较前一个等长时段增加。',走弱条件:'价格在均价线下方持续走低，反弹时成交量减少。',风险提示:'这是界面演示，不是实际模型回答。'}))
        analysis(selected);send('reader',{expanded:true});return
      }
      analysis(selected,i===31?3:0)
      if(i===31)send('reader',{expanded:false})
      if(i===32){journal.rows=[];ai.results.clear()}
      return
    }
    if(i===28||i===29){go(5);analysis(selected,i-27);return}
    if(i===24){go(1);$('main').scrollTop=$('main').scrollHeight;return}
    if(i===26){
      for(const id of state.ids){
        const q=quotes[id]
        if(q)state.holdings[id]={qty:100,cost:q.prev,added:0,entry:0,name:q.name,day:q.date}
      }
      go(11);state.holdings={};return
    }
    if(i===27){
      go(5);go(10)
      const saved=ai.ready;ai.ready=true;scheduleStudy();ai.ready=saved;return
    }
    go([10,12,14,1,16][i-21]);return
  }
  if(i===17){
    dismiss()
    const q=quotes[selected]
    if(q)state.holdings[selected]={qty:100,cost:q.prev,added:0,entry:0,name:q.name,day:q.date}
    go(5);return
  }
  if(i===18){state.holdings={};go(6);return}
  if(i===19){go(3);return}
  if(i===20){go(5);return}
  if(i===16){settings();return}
  if(i===15){Pickers.close(false);dismiss();go(4);return}
  if(i===12){go(4);$('.boardDate')?.click();return}
  if(i===13){go(1);$('#minuteMode').click();return}
  if(i===14){Pickers.close(false);settings();$('#globalAI').click();$('#provider').click();return}
  if(i===10||i===11){go(1);switchChart(i===10?'five':'daily');return}
  if(i===8){dismiss();go(4);return}
  if(i===9){if(review.dates[1])chooseDay(review.dates[1]);return}
  if(i===7){dismiss();go(0);addStock();$('#code').value='平安';lookup($('#code'));return}
  if(i===5){dismiss();go(1);analysis();return}
  if(i===6){settings();$('#globalAI').click();return}
  if(i===3){edit();changeKey(0,'rsi')}else go(i)
  if(i===2){state.rules.push({id:selected,on:true,any:false,parts:[{key:'price',op:'ge',value:0.01}]});evaluate();render()
    send('log',{text:'smoke logs '+JSON.stringify(state.logs)})
  }}
function startNavigationTest(){
  state={...defaults,on:false,radar:{...Stats.radarDefaults}}
  selected=state.ids[0]
  initArchive('[]',true)
  initResearch();initPaper()
  go(5)
}
async function verifyNavigation(offline=false){
  const must=(ok,msg)=>{if(!ok)throw Error(msg)}
  const previousLogs=state.logs
  try{
    const click=(root,label)=>{
      const btn=[...root.children].find(el=>el.textContent===label)
      must(btn,'missing '+label)
      btn.click()
      must(btn.hasAttribute('aria-current')&&root.querySelectorAll('[aria-current]').length===1,'active '+label)
    }
    const check=()=>{
      const main=$('main').getBoundingClientRect(),foot=mainNav.getBoundingClientRect()
      must(main.bottom<=foot.top+1&&foot.bottom<=innerHeight+1&&main.top>=subNav.getBoundingClientRect().bottom-1,'fixed navigation')
      must([mainNav,subNav,$('header'),$('main')].every(el=>el.scrollWidth<=el.clientWidth+1),'page overflow '+tab)
      must($('#smaller').getBoundingClientRect().left>innerWidth-220,'zoom in draggable region')
    }
    must($('#percent').textContent==='80%'&&mainNav.children.length===6,'nav zoom')
    check()
    state.logs=[{radar:true,text:'radar-only',name:'A',time:'',price:''},{text:'rule-only',name:'B',time:'',price:''}]
    click(mainNav,'投研');click(subNav,'早报与复盘');check();click(subNav,'多角色');check()
    click(mainNav,'模拟');click(subNav,'模拟持仓');check();click(subNav,'策略对比');check()
    click(mainNav,'雷达');click(subNav,'实时异动');check();click(subNav,'异动记录')
    must($('main').textContent.includes('radar-only')&&!$('main').textContent.includes('rule-only'),'radar logs')
    click(mainNav,'提醒');click(subNav,'提醒规则');check();click(subNav,'触发记录')
    must(!$('main').textContent.includes('radar-only')&&$('main').textContent.includes('rule-only'),'alert logs')
    click(mainNav,'推演');click(subNav,'推演历史');check();click(subNav,'规则对照');check()
    click(subNav,'明日推演');check()
    click(mainNav,'行情')
    must(tab===5,'remember holdings')
    click(subNav,'自选');check();click(subNav,'指标');check();click(mainNav,'行情')
    must(tab===0,'return home')
    $('.cell').click()
    must(tab===1&&$('#subNav [aria-current]').textContent==='指标','stock to indicators')
    state.logs=previousLogs
    send('log',{text:'Navigation: 6 sections, 18 pages, filtered logs and zoom 80% passed'})
    if(!offline){send('navigationPassed');return}
    await verifyCompanions(must)
    for(const level of [70,100,110,120,130,140,150,160,100]){
      $('#'+(level===100?'percent':level===70?'smaller':'larger')).click()
      for(let k=0;k<60&&$('#percent').textContent!==level+'%';k++)await new Promise(resolve=>setTimeout(resolve,25))
      await new Promise(resolve=>setTimeout(resolve,125))
      must($('#percent').textContent===level+'%','scale '+level)
      for(const id of pages.keys()){
        go(id);check()
      }
    }
    await verifyUpgrade(must)
    send('log',{text:'Offline navigation and zoom test passed'})
    send('passed')
  }catch(e){state.logs=previousLogs;send('failed',{text:String(e)})}
}
async function verifyUI(){
  const must=(x,msg)=>{if(!x)throw Error(msg)}
  try{
    Pickers.close(false);dismiss();go(4)
    for(let k=0;review.busy&&k<300;k++)await new Promise(r=>setTimeout(r,50))
    must(review.view&&review.view.pool.rows.length>0,'market pools unavailable')
    send('log',{text:'Board '+JSON.stringify([review.day,review.view.ranked.length,review.view.opened.length,review.view.ranked.slice(0,3).map(p=>[p.name,p.score]),review.view.stages])})
    const checkMenu=trigger=>{
      trigger.click()
      const list=$('#activePicker'),box=list.getBoundingClientRect()
      must(box.top>52&&box.left>=0&&box.right<=innerWidth&&box.bottom<innerHeight,'menu bounds')
      must([...list.querySelectorAll('span')].every(label=>label.scrollWidth<=label.clientWidth+1),'menu label clipped')
      return list
    }
    function press(list,key){list.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))}
    const dateMenu=checkMenu($('.boardDate'))
    render();must($('#activePicker')===dateMenu,'refresh interrupts menu')
    press(dateMenu,'Home');press(dateMenu,'Enter')
    for(let k=0;review.busy&&k<300;k++)await new Promise(r=>setTimeout(r,50))
    must(review.day===review.dates[0]&&review.view?.day===review.day&&!$('#activePicker'),'date keyboard selection')
    checkMenu($('.boardDate')).children[1].click()
    for(let k=0;review.busy&&k<300;k++)await new Promise(r=>setTimeout(r,50))
    must(review.day===review.dates[1]&&review.view?.day===review.day,'date mouse selection')
    choosePool(1)
    $('#boardAI').click()
    must($('#boardAI').disabled&&!$('#provider')&&!$('#apiKey'),'missing key never opens a board key form')
    const savedProfile={...ai.catalog,openai:{ready:true,model:'test-shared',address:''}}
    configured('openai',savedProfile,'');render()
    const rulesBefore=JSON.stringify(review.view.ranked)
    $('#boardAI').click()
    const run=ai.pending
    must(run?.scope==='review'&&run.names.length===5&&$('#boardReport'),'group request pending')
    dismiss();choosePool(2)
    for(let k=0;ai.pending&&k<300;k++)await new Promise(r=>setTimeout(r,50))
    must(boardReports.get(run.key)?.ok&&!$('#boardReport'),'group isolated response')
    choosePool(1);$('#boardAI').click()
    must(!$('#apiKey')&&!$('#globalAI')&&$('.reportModel').textContent.includes('test-shared'),'shared board profile')
    must(!ai.pending&&$('.reportBody').textContent.includes('<b>仅文本</b>')&&!$('.reportBody b'),'reuse safe text')
    must(JSON.stringify(review.view.ranked)===rulesBefore,'ranking intact')
    dismiss()
    must(archive.rows.length===1&&archive.rows[0].picks.length===5,'saved candidates')
    boardReports.clear();initArchive(JSON.stringify(archive.rows),true)
    must(boardReports.get(run.key)?.ok&&!archive.invalid,'report restoration')
    go(3);$('.archiveItem').click()
    must($('.reportBody').textContent.includes('<b>仅文本</b>')&&!$('.reportBody b'),'archived text')
    dismiss();go(4);choosePool(0);boardReports.clear()
    send('log',{text:'Board AI report isolation, notices and reuse passed'})
    go(10)
    for(const k of ['am','pm']){
      await startResearch(k)
      for(let i=0;ai.pending&&i<120;i++)await new Promise(r=>setTimeout(r,40))
      const r=state.research.reports[0]
      must(r?.key===k&&!r.failed&&r.text.includes('收盘日'),'market briefing '+k+' '+(r?.text||'no report'))
      dismiss()
    }
    state.research.reports=[]
    send('log',{text:'Both market briefings with mock responses passed'})
    go(4)
    $('.boardRates').click();must($('article').textContent.includes('晋级明细'),'stage details');dismiss()
    choosePool(1);must($('.boardCard'),'first boards')
    $('.boardActions button').click();must($('article').textContent.includes('评分明细'),'breakdown')
    dismiss();const candidate=review.view.ranked.find(p=>!state.ids.includes(p.id))
    if(candidate){
      boardAdd(candidate.id)
      for(let k=0;k<180&&!state.ids.includes(candidate.id);k++)await new Promise(r=>setTimeout(r,50))
      must(state.ids.includes(candidate.id),'add candidate')
      removeStock(0);$('#confirm').click();go(4)
    }
    choosePool(2);must($('.boardModes .selected').textContent.includes('炸板'),'broken')
    choosePool(0)
    dismiss();go(2);edit();changeKey(0,'rsi')
    must(Object.keys(quotes).length>=7&&points(selected).length>60,'missing quotes or K lines')
    must($('#trial').textContent.includes('60 个有效交易日'),'trial')
    for(const item of document.querySelectorAll('article .picker')){
      press(checkMenu(item),'Escape')
      must($('#trial')&&!$('#activePicker'),'Esc closes only menu')
    }
    const logsBefore=state.logs.length
    evaluate();must(logsBefore===state.logs.length,'repeated signal')
    toggleMonitor();must(!state.on,'pause')
    $('#saveRule').click();must(state.rules.length===2&&state.rules[0].parts[0].key==='rsi','save')
    removeRule(0);$('#confirm').click();must(state.rules.length===1,'delete')
    go(0)
    const original=[...state.ids],pinTarget=original[2]
    document.querySelectorAll('.pinStock')[2].click()
    must(tab===0&&$('.cell').classList.contains('pinned')&&watchOrder()[0]===pinTarget,'inline pin')
    state=JSON.parse(JSON.stringify(state));render()
    must(state.pinned===pinTarget&&watchOrder()[0]===pinTarget,'restored pin')
    addStock();$('#code').value='600900'
    await addById('sh600900');must($('#err').textContent.includes('已经'),'duplicate')
    $('#code').value='600036'
    await add({preventDefault(){}});must($('#suggestions [data-code="sh600036"]'),'code search');await addById('sh600036');must(state.ids[0]==='sh600036','add stock')
    must(watchOrder()[0]===pinTarget&&watchOrder()[1]==='sh600036','new add preserves pin')
    $('.cell').click();must(selected===pinTarget&&tab===1,'pinned details');go(0)
    manage();document.querySelectorAll('.managePin')[1].click()
    must(state.pinned==='sh600036'&&document.querySelectorAll('.pinned').length===1,'replace pin')
    $('.managePin').click();dismiss()
    must(!state.pinned&&watchOrder()[0]==='sh600036','unpin')
    $('.pinStock').click()
    $('.deleteStock').click();must(tab===0&&$('#confirm'),'remove without opening detail')
    $('#confirm').click();must(!state.pinned&&watchOrder().join()===original.join(),'remove pinned stock')
    addStock();$('#code').value='招商银行';await lookup($('#code'))
    must($('#suggestions [data-code="sh600036"]'),'Chinese name search')
    $('#suggestions [data-code="sh600036"]').click()
    for(let i=0;state.ids[0]!=='sh600036'&&i<120;i++)await new Promise(r=>setTimeout(r,50))
    must(state.ids[0]==='sh600036','add by name')
    $('.deleteStock').click();$('#confirm').click()
    selectStock(0);must(intraday(selected).length>0&&$('.intraday'),'minutes')
    $('.intraday').dispatchEvent(new MouseEvent('mousemove',{clientX:66}))
    must($('#cursor').hasAttribute('d'),'inspect intraday point')
    $('[data-period="five"]').click()
    must($('.fiveChart')&&fivePoints.length>900&&new Set(fivePoints.map(p=>p.date)).size===5,'five sessions')
    $('.fiveChart').dispatchEvent(new MouseEvent('mousemove',{clientX:74}))
    must($('#fiveCursor').getAttribute('d'),'inspect five')
    switchChart('daily');must($('.kChart')&&!$('.intraday'),'daily')
    moveChart('back');must(offset>0,'scroll candles');moveChart('latest')
    $('.kChart').dispatchEvent(new MouseEvent('mousemove',{clientX:66}))
    must($('#kCursor').getAttribute('d'),'inspect candle')
    for(const group of [['week','month'],['m1','m5','m15'],['m30','m60','m120']]){
      await Promise.all(group.map(mode=>requestK(selected,mode)))
      for(const mode of group){
        switchChart(mode)
        must($('.kChart')&&chartRows.length>1&&$('#means').textContent.includes('MA20'),'K line '+mode)
        must($('.period').scrollWidth<=$('.period').clientWidth+1,'period overflow')
      }
    }
    send('log',{text:'All 11 chart periods and chart controls passed'})
    switchChart('minute')
    press(checkMenu($('main .picker')),'Escape')
    checkMenu($('#minuteMode')).children[1].click()
    must(chartMode==='m5','minute menu')
    switchChart('minute')
    settings();must($('article').textContent.includes('刷新间隔'),'settings')
    checkMenu($('article .picker')).children[2].click()
    must(state.seconds===30,'refresh selection')
    dismiss();go(1);$('#aiButton').click()
    must($('#analysis').textContent.includes('本地计算'),'local analysis')
    await $('#analysis').loaded
    const day=$('#analysis').day
    send('log',{text:'Intraday data '+JSON.stringify([day.分时截至,day.VWAP,day.五分钟?.截至,day.十五分钟?.截至])})
    must(day.分时截至&&day.VWAP>0,'minute data and VWAP')
    must($('.activeModel').textContent.includes('test-shared')&&!$('#apiKey')&&!$('#globalAI')&&!$('#runAI').disabled,'same profile for stock')
    dismiss();configured('openai',{...savedProfile,openai:{ready:false,model:'',address:''}},'');analysis()
    must($('#runAI').disabled&&!$('#apiKey')&&!$('#provider'),'stock missing key hint only')
    dismiss();$('#setting').click();$('#globalAI').click()
    must($('#apiKey').type==='password'&&document.querySelectorAll('#apiKey').length===1,'single key field')
    for(const provider of ['deepseek','qwen','ollama','custom','openai']){
      checkMenu($('#provider')).children[Object.keys(providers).indexOf(provider)].click()
      must($('#provider').value===provider,'provider selection')
      if(provider==='custom')must($('#apiAddress').value===''&&!$('#apiKey').value,'isolated provider')
      if(provider==='ollama')must($('#apiKey').parentElement.hidden,'local has no key')
    }
    send('log',{text:'Date, stock, minute, alerts, refresh and AI menus passed'})
    must($('main .chart') && $('main .stat').textContent.includes('RSI 6'),'indicator panel')
    configured('openai',savedProfile,'');must($('#globalAI').textContent.includes('test-shared'),'settings status');dismiss();analysis();$('#question').value='均线怎么看？';$('#runAI').click()
    for(let i=0;!$('#report')&&i<320;i++)await new Promise(r=>setTimeout(r,40))
    must($('#report').textContent.includes('<b>仅文本</b>')&&!$('#report b'),'response text')
    must(!JSON.stringify(state).includes('测试回包'),'state leak')
    const previous=journal.rows[0]
    $('#question').value='和上次相比呢？'
    await runAnalysis()
    for(let i=0;ai.pending&&i<120;i++)await new Promise(r=>setTimeout(r,40))
    must(journal.rows[0]?.parent===previous.created&&stockConversation(selected).length===2,'follow-up branch')
    must($('.priorTurns').textContent.includes('均线怎么看'),'earlier turn visible')
    send('log',{text:'Verified follow-up, new quote, isolated history and text fallback'})
    dismiss();go(0)
    go(5);positionEditor()
    const held=$('#heldID').value
    $('#heldQty').value=100;$('#heldCost').value=10;$('#addedQty').value=150;$('#savePosition').click()
    must($('#posError').textContent&&!state.holdings[held],'check added quantity')
    $('#addedQty').value=20;$('#addedCost').value=11;$('#savePosition').click()
    must(tab===5&&state.holdings[held]?.qty===100&&$('.portfolioGrid'),'save position')
    positionEditor(held,true);$('#heldQty').value=200;$('#savePosition').click()
    must(state.holdings[held].qty===200,'edit position')
    removeStock(state.ids.indexOf(held));$('#confirm').click()
    must(tracked().includes(held)&&!state.ids.includes(held),'independent holding')
    dropPosition(held);$('#confirm').click();must(!tracked().includes(held),'remove position')
    addForPosition();await addById(held)
    must($('#heldID').value===held&&!state.ids.includes(held),'stock lookup independent of watchlist')
    dismiss();go(6);radarSettings()
    checkMenu($('#rdminutes')).children[1].click();$('#rdmultiple').value=4
    $('#radarForm .primary').click()
    must(state.radar.minutes===3&&state.radar.multiple===4&&$('.radarRows'),'radar settings')
    flipRadar();must(!state.radar.on,'radar switch')
    go(9);await syncArchive(true)
    const verified=archive.rows.flatMap(r=>r.picks).filter(p=>p.outcome)
    send('log',{text:'Archive verification: '+archive.status+' records '+archive.rows.length+' verified '+verified.length})
    must(verified.length>0&&verified.every(p=>Number.isFinite(p.outcome.gain)),'historical price verification')
    go(0)
    const steps=[110,120,130,140,150,160,100,90,80,70,100]
    for(const level of steps){
      const button=level===100?'percent':level>100?'larger':'smaller'
      $('#'+button).click()
      for(let i=0;i<50&&$('#percent').textContent!==level+'%';i++)await new Promise(r=>setTimeout(r,30))
      await new Promise(r=>setTimeout(r,120))
      const fits=['main','footer','.cell','#mainNav','#subNav','header'].every(s=>$(s).scrollWidth<=$(s).clientWidth+1)
      must($('#percent').textContent===level+'%'&&fits&&$('footer').getBoundingClientRect().bottom<=innerHeight+1,'scale '+level)
      if(level===160||level===70)must($('#'+button).disabled,'zoom limit')
    }
    send('passed')
  }catch(e){send('failed',{text:String(e)})}
}
function verifyTradeUI(must,id){
  const original=JSON.stringify(state.holdings)
  const paper=JSON.stringify(state.books)
  const fill=(qty,price,fee)=>{
    $('#tradeQty').value=qty;$('#tradePrice').value=price;$('#tradeFee').value=fee
    $('#tradePrice').dispatchEvent(new Event('input',{bubbles:true}))
  }
  go(5)
  $('.recordSell').click()
  fill(101,10,0)
  must($('#saveTrade').disabled&&$('#tradePreview').textContent.includes('超过可卖'),'reject oversell')
  fill(40,11,1)
  must(!$('#saveTrade').disabled&&$('#tradePreview').textContent.includes('+79.00'),'realized profit preview')
  $('#saveTrade').click()
  must(state.holdings[id].qty===60&&state.trades[0].realized===7900,'partial sale')
  positionEditor(id,true);$('article .recordSell').click()
  $('#sellAll').click()
  must(+$('#tradeQty').value===60,'fill sellable balance')
  fill(60,10,1);$('#saveTrade').click()
  must(!state.holdings[id]&&state.trades.length===2&&ledgerSummary().realized===138,'retain closed position profit')
  tradeForm('buy',id)
  fill(50,9,1);$('#saveTrade').click()
  must(state.holdings[id].added===50&&state.trades.length===3,'new buy after close')
  $('.recordSell').click()
  must($('#sellAll').disabled&&$('#saveTrade').disabled,'T+1 lock')
  dismiss();openTrades(id)
  must($('main').textContent.includes('做 T 净差额')&&$('main').textContent.includes('清仓'),'ledger display')
  showPairs();must($('article').textContent.includes('50 股'),'T matched');dismiss()
  for(let i=0;i<3;i++){
    confirmUndo(state.trades[0].key)
    $('#undoTrade').click()
  }
  must(JSON.stringify(state.holdings)===original&&!state.trades.length&&JSON.stringify(state.books)===paper,'reverse trades without touching paper accounts')
  const day=E.clock().date
  const rec={id,name:'测试股票',day,qty:300,prev:10}
  state.holdings[id]={...state.holdings[id],qty:1000,cost:10.125}
  Ledger.record(state,{...rec,side:'sell',price:10.40},day)
  tradeForm('buy',id);fill(300,10.20,'')
  must($('#tradePreview').textContent.includes('10.0766'),'preview diluted basis')
  $('#saveTrade').click()
  must($('main').textContent.includes('10.0766'),'position diluted basis')
  const snapshot=JSON.stringify([state.holdings,state.trades])
  positionEditor(id,true)
  must($('#heldCost').value==='10.0766','edit diluted basis')
  $('#savePosition').click()
  must(snapshot===JSON.stringify([state.holdings,state.trades]),'no-op correction preserves precision and undo')
  explainBasis(id)
  must($('article').textContent.includes('0.0484')&&$('article').textContent.includes('10.1525'),'basis reconciliation')
  const prevQuotes=quotes,prevFailed=failed
  quotes={[id]:{...quotes[id],date:day,price:10.05,prev:10}}
  failed=new Set()
  reconcileForm(id)
  $('#brokerValue').value='10050';$('#brokerProfit').value='-26.80'
  $('#brokerProfit').dispatchEvent(new Event('input',{bubbles:true}))
  must($('#brokerPreview').textContent.includes('10,076.80'),'broker snapshot preview')
  $('#applyBasis').click()
  must(['-26.80','+110.00','+98.38','-0.266%'].every(v=>$('main').textContent.includes(v)),'reference and net P&L')
  explainDaily()
  must($('article').textContent.includes('11.62'),'fees in daily breakdown')
  explainBasis(id);reconcileForm(id);$('#restoreBasis').click()
  must(snapshot===JSON.stringify([state.holdings,state.trades]),'restore costs after broker adjustment')
  quotes=prevQuotes;failed=prevFailed
  openTrades(id)
  must($('main').textContent.includes('10.0766'),'trade history uses diluted basis')
  state.holdings=JSON.parse(original);state.trades=[]
  send('log',{text:'Portfolio trades, T+1, undo, diluted basis and unchanged save passed'})
}
async function verifyUpgrade(must){
  configured('openai',{...ai.catalog,openai:{ready:true,model:'test',address:''}},'')
  const id=state.ids[0],today=E.clock().date
  quotes[id]={id,name:'测试股票',date:today,time:E.clock().time,ms:Date.now(),price:10,high:11,low:9,prev:10,pct:0,volume:100}
  bars[id]={date:today,rows:Array.from({length:40},(_,i)=>[new Date(Date.parse(today)-(40-i)*86400000).toISOString().slice(0,10),10,10,11,9])}
  state.holdings={[id]:{qty:100,cost:9,name:'测试股票',day:today,added:0,entry:0}}
  const held=JSON.stringify(state.holdings)
  verifyTradeUI(must,id)
  go(1);must(document.querySelectorAll('.techValues').length===3,'technical groups')
  $('#quickStock').click()
  must($('#priceID').value===id&&$('#savePrice').disabled,'stock opens price editor')
  const enterPrice=(op,value)=>{
    const input=$('#price-'+op)
    input.value=value;input.dispatchEvent(new Event('input'))
  }
  enterPrice('ge','11.00');enterPrice('le','11.50')
  must($('#savePrice').disabled,'inverted price bounds')
  enterPrice('le','9.00')
  $('#price-bubble').click()
  must($('#savePrice').disabled,'must select delivery')
  $('#price-sound').click();$('#price-system').click()
  for(let k=0;k<100&&permissionState==='waiting';k++)await new Promise(r=>setTimeout(r,20))
  must(!$('#savePrice').disabled&&$('article').scrollWidth<=$('article').clientWidth+1,'permission and layout')
  pricePermission(permissionToken,'denied')
  must($('#savePrice').disabled&&!$('#permissionHint').hidden,'declined permission blocks system channel')
  pricePermission(permissionToken,'allowed')
  const logCount=state.logs.length
  $('#tryNotice').click()
  must(state.logs.length===logCount,'test delivery does not register a hit')
  $('.priceFrequency button').click()
  $('#savePrice').click()
  must(tab===2&&state.rules[0]?.quick&&state.rules[0].once&&$('.quickRule'),'save price rule')
  const ref=state.rules[0],ms=Date.parse('2026-12-16T10:00:00+08:00')
  const sample={...quotes[id],date:'2026-12-16',time:'10:00:00',price:11,ms}
  const logs=state.logs.length
  checkPrices({[id]:sample},ms)
  must(state.logs.length===logs,'paused price checks')
  state.on=true
  const balloon=checkPrices({[id]:sample},ms)
  state.on=false
  must(!balloon&&ref.parts[0].done&&ref.on&&state.logs[0].text.includes('涨到'),'channel and event')
  $('#quickNew').click()
  must(!$('#use-ge').checked&&$('#use-le').checked&&$('#price-sound').checked,'restore independent price settings')
  enterPrice('ge','12')
  $('#price-system').click()
  $('#savePrice').click()
  must(state.rules.length===1&&state.rules[0].parts[0].value===12,'update without duplicates')
  removeRule(0);$('#confirm').click();state.logs.splice(0,1)
  go(1)
  send('log',{text:'Quick alerts, mock notification permission, one-shot targets and editing passed'})
  analysis(id,1);await $('#analysis').loaded
  must($('#dayTrend').textContent.includes('分钟指标')&&$('#dayTrend').textContent.includes('VWAP'),'intraday tabs')
  $('.dayTabs button:nth-child(3)').click()
  must(!$('#estimateDay').closest('[data-view]').hidden&&$('#estimateDay').textContent.includes('保本价差'),'fee card')
  const quantity=$('[data-field="qty"]')
  quantity.value='100';quantity.dispatchEvent(new Event('input'))
  switchSide(1)
  must(dayInputs.get(id).qty===100&&dayInputs.get(id).first==='sell','estimate parameters')
  must(!$('article').scrollWidth||$('article').scrollWidth<=$('article').clientWidth+1,'fee layout')
  dayButton()
  must($('#question').value.includes('做 T')&&!$('#question').closest('[data-view]').hidden,'T prompt')
  await runAnalysis()
  for(let n=0;ai.pending&&n<100;n++)await new Promise(resolve=>setTimeout(resolve,30))
  must($('#report')?.textContent.includes('做 T'),'T answer')
  must(journal.rows.length===1&&stockConversation(id).length===1,'stock history')
  const first=journal.rows[0]
  must(first.price===10&&first.id===id&&first.question.includes('做 T'),'stock metadata')
  changeStudyTab(3)
  $('.stockHistoryRow').click()
  must($('#resumeStock')&&!$('#stockHistory b'),'open report as text')
  $('#resumeStock').click()
  must($('#runAI').textContent==='追问','resume conversation')
  $('#question').value='前后对比？'
  $('#question').dispatchEvent(new Event('input'))
  const initialWidth=innerWidth
  const expand=async expected=>{
    $('#expandStudy').click()
    for(let k=0;k<80&&isReading()!==expected;k++)await new Promise(r=>setTimeout(r,30))
    await new Promise(r=>setTimeout(r,180))
    must(isReading()===expected&&$('#question')?.value==='前后对比？','reader retains draft')
    must($('#analysis').scrollWidth<=$('#analysis').clientWidth+2,'reader width')
  }
  await expand(true)
  must(innerWidth>initialWidth&&$('.talkColumn').getBoundingClientRect().left>$('.quoteColumn').getBoundingClientRect().right,'reader columns')
  await expand(false)
  must(Math.abs(innerWidth-initialWidth)<2,'restore panel')
  quotes[id].price=10.2
  updateStockComparison()
  must($('#priceChange').classList.contains('shifted')&&!ai.pending,'price movement without AI')
  quotes[id].price=10
  freshStock()
  must(!stockConversation(id).length&&journal.rows.length===1,'new conversation')
  restoreStockReports(JSON.stringify(journal.rows))
  analysis(id,3);$('.stockHistoryRow').click()
  $('#deleteStockReport').click();$('#deleteStockReport').click()
  must(!journal.rows.length&&!$('.stockHistoryRow'),'delete stock record')
  dismiss()
  edit();changeKey(0,'dif');must(!$('#saveRule').disabled&&$('article').textContent.includes('DEA'),'MACD rule');dismiss()
  go(10);scheduleStudy();$('#amOn').click();$('#scheduleForm button.primary').click()
  must(state.research.am==='08:30','scheduled morning')
  for(const [page,key] of [[11,'portfolio'],[12,'debate']]){
    go(page);confirmStudy(key);$('#confirmStudy').click()
    for(let n=0;ai.pending&&n<150;n++)await new Promise(resolve=>setTimeout(resolve,25))
    const r=state.research.reports[0]
    must(r?.key===key&&!r.failed&&!$('.reportBody b')&&$('.reportBody').textContent.includes('<b>仅文本</b>'),'safe '+key)
    if(key==='debate')must(roles.every(role=>r.text.includes(role)),'five roles')
    dismiss()
  }
  go(12);startResearch('debate');stopStudy()
  must(!ai.pending&&state.research.reports[0]?.failed,'stopped job');dismiss()
  go(14);paperSettings();$('#paperOn').click();$('#paperStop').value='4';$('#riskForm button.primary').click()
  must(state.books.manual.enabled&&state.books.manual.stop===4,'paper settings')
  orderForm();must($('#placePaper').disabled,'no trade on pause');dismiss()
  const realClock=E.clock,realLive=E.live
  try{
    E.clock=()=>({date:today,time:'10:00:00',open:true})
    E.live=q=>!!q
    state.on=true
    orderForm()
    must(!$('#placePaper').disabled,'live paper preview')
    quotes[id].price=11;$('#placePaper').click()
    must(!state.books.manual.fills.length,'reconfirm changed price')
    $('#placePaper').click()
    must(state.books.manual.fills.length===1,'manual fill')
    orderForm(id);must($('#placePaper').disabled,'same day locked');dismiss()
  }finally{state.on=false;E.clock=realClock;E.live=realLive}
  state=JSON.parse(JSON.stringify(state));initResearch();initPaper()
  go(15);must($('main').textContent.includes('测试股票')&&state.books.manual.positions[id].qty===100,'restored fills')
  must(held===JSON.stringify(state.holdings)&&state.research.reports.length===3,'isolated holdings and reports')
  send('log',{text:'Research, paper accounts, indicators and restoration passed'})
}
send('ready')
