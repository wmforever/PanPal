'use strict'
const providers={
  openai:['OpenAI','gpt-5.4-mini','https://api.openai.com/v1/responses'],
  deepseek:['DeepSeek','deepseek-flash','https://api.deepseek.com/chat/completions'],
  qwen:['通义千问 · 北京','qwen-plus','填写阿里云百炼北京地域的工作空间 ID。'],
  ollama:['Ollama · 本机','','http://127.0.0.1:11434/v1/chat/completions'],
  custom:['自定义兼容接口','','填写完整的 HTTPS Chat Completions 地址，仅使用你信任的服务。']
}
const ai={provider:'openai',catalog:{},ready:false,model:'gpt-5.4-mini',pending:null,results:new Map(),questions:new Map()}
function configured(active,items,error){
  ai.provider=active;ai.catalog=items
  ai.ready=items[active].ready;ai.model=items[active].model||providers[active][1]
  if(!$('#keyStatus'))return
  if(error){$('#keyStatus').textContent=error;$('#saveKey').disabled=false;return}
  journal.errors.clear();ai.results.clear();ai.questions.clear();boardReports.clear();restoreReports()
  const deleted=!!$('#removeKey')
  dismiss();settings()
  toast(deleted?'已移除此接口的密钥':'全局 AI 设置已保存')
}
function aiLabel(){
  return ai.ready?providers[ai.provider][0]+' · '+ai.model:'未配置'
}
function globalAIEntry(){
  return `<button id="globalAI" class="wide" onclick="apiSettings()">
    <span><b>全局 AI 设置</b><small>${esc(aiLabel())}</small></span>
    <span class="link">${ai.ready?'管理':'配置'} ›</span>
  </button>`
}
function sendModelRequest(request,input){
  if(!ai.ready||request!==ai.pending)return
  send('analyze',{scope:request.scope||'stock',token:request.token,provider:ai.provider,input:JSON.stringify(input)})
}
function apiSettings(provider=ai.provider){
  if(ai.pending){toast('请先等待分析完成或停止等待');return}
  const [,defaultModel,hint]=providers[provider],profile=ai.catalog[provider]||{}
  const local=provider==='ollama',address=provider==='custom'||provider==='qwen'
  modal('全局 AI 设置',`
    <div class="sharedNote">个股分析和 AI 推演共用以下配置，保存后同时生效。</div>
    <div class="spread mb"><span class="dim">服务商</span><span class="tag">当前 · ${providers[ai.provider][0]}</span></div>
    <select id="provider" class="wide" onchange="apiSettings(this.value)">${choices(Object.fromEntries(Object.entries(providers).map(([id,p])=>[id,p[0]])),provider)}</select>
    <div class="hint" style="overflow-wrap:anywhere">${hint}</div>
    ${address?`<input class="mt" id="apiAddress" value="${esc(profile.address||'')}" oninput="addressChanged()" spellcheck="false" placeholder="${provider==='qwen'?'工作空间 ID':'https://…/v1/chat/completions'}">`:''}
    <div ${local?'hidden':''}>
      <div class="spread mt mb"><span class="dim">API Key</span>${provider==='openai'?`<button class="link" onclick="send('keysPage')">获取 API Key ↗</button>`:''}</div>
      <input id="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${profile.ready?'已保存，无需重复填写':'粘贴此服务商的密钥'}" maxlength="1024">
    </div>
    <div class="dim mt mb">模型 ID</div>
    <input id="apiModel" spellcheck="false" autocomplete="off" placeholder="${local?'输入本机已安装的模型名称':'输入服务商提供的模型 ID'}" value="${esc(profile.model||defaultModel)}">
    <div class="hint">${local?'请先启动 Ollama。仅连接本机地址，请选择已下载的本地模型。':'密钥按接口存入 系统密钥存储。保存不调用模型，发送分析可能产生费用。'}</div>
    <p id="keyStatus" class="danger"></p>
    <button class="primary big wide mt" id="saveKey" onclick="saveKey()">保存全局设置</button>
    ${profile.ready&&!local?'<button id="deleteKey" class="wide mt danger" onclick="deleteKey()">移除此接口的密钥</button>':''}`)
  $('article').scrollTop=0
}
function addressChanged(){
  const saved=ai.catalog[$('#provider').value],same=saved?.ready&&saved.address===$('#apiAddress').value.trim()
  $('#apiKey').value=''
  $('#apiKey').placeholder=same?'已保存，无需重复填写':'新地址需重新填写密钥'
  if($('#deleteKey'))$('#deleteKey').disabled=!same
}
function saveKey(){
  const key=$('#apiKey').value.trim(),model=$('#apiModel').value.trim(),provider=$('#provider').value
  const address=$('#apiAddress')?.value.trim()||''
  const saved=ai.catalog[provider]
  if(!model||(!key&&provider!=='ollama'&&(!saved?.ready||saved.address!==address))){$('#keyStatus').textContent='请填写此接口的密钥和模型 ID。';return}
  $('#saveKey').disabled=true
  $('#apiKey').value=''
  send('setAI',{provider,address,key,model})
}
function deleteKey(){
  const provider=$('#provider').value,address=ai.catalog[provider].address
  modal('移除密钥',`<p>从 系统密钥存储移除 ${providers[provider][0]} 的密钥？</p><span id="keyStatus"></span><div class="row mt" id="removeKey"><button class="alt wide" onclick="apiSettings()">取消</button><button id="saveKey" class="danger alt wide">确认移除</button></div>`)
  $('#saveKey').onclick=()=>send('deleteAI',{provider,address})
}
function snapshot(data,live){
  const q=data.at(-1)
  if(!q)return null
  const round=v=>Number.isFinite(v)?Number(v.toFixed(3)):undefined
  const change=n=>data.length>n?round((q.price/data.at(-n-1).price-1)*100):undefined
  const a=data.slice(-20)
  return {
    证券:q.name,代码:q.id,北京时间:q.date+' '+q.time,类型:live?'盘中报价，末根未收盘':q.time>='11:30'&&q.time<'13:00'?'午间快照，日线未收盘':'历史快照，末根可能未收盘',
    最新价:q.price,昨收:q.prev,涨跌幅百分比:q.pct,
    MA5:round(q.ma5),MA10:round(q.ma10),MA20:round(q.ma20),MA60:round(q.ma60),RSI6:round(q.rsi),
    DIF:round(q.dif),DEA:round(q.dea),MACD柱:round(q.hist),K:round(q.k),D:round(q.d),J:round(q.j),布林上轨:round(q.bollUp),布林下轨:round(q.bollDown),
    五日涨跌百分比:change(5),二十日涨跌百分比:change(20),
    区间天数:a.length,区间最低:Math.min(...a.map(p=>p.low)),区间最高:Math.max(...a.map(p=>p.high)),
    日线列:['日期','开','高','低','收或最新'],日线:data.slice(-30).map(p=>[p.date,p.open,p.high,p.low,p.price])
  }
}
if(typeof module!=='undefined')module.exports={snapshot}
function aiSummary(s){
  const pos=v=>s.最新价>v?'上方':s.最新价<v?'下方':'附近'
  const a=[]
  if(s.MA5&&s.MA20)a.push('现价在 5 日均线'+pos(s.MA5)+'、20 日均线'+pos(s.MA20)+'。')
  if(s.五日涨跌百分比!=null)a.push('近 5 日涨跌幅 '+pct(s.五日涨跌百分比)+'。')
  if(s.区间天数>1)a.push('近 '+s.区间天数+' 个交易日价格区间为 '+fmt(s.区间最低)+' 至 '+fmt(s.区间最高)+'。')
  if(s.RSI6!=null)a.push('RSI 6 为 '+fmt(s.RSI6)+'。')
  return a.join('')||'暂无足够日线数据，请稍后刷新。'
}
const tQuestion='结合分时量价、VWAP、5 分钟和 15 分钟指标、支撑压力及往返费用，分析今天的做 T 空间和风险。'
const stockTopics={
  '做 T 空间':tQuestion,
  '趋势分析':'结合三个周期说明趋势、分歧和验证条件。',
  '风险分析':'目前有哪些风险？哪些变化会推翻当下判断？',
  '分时量价':'比较最近两个等长时段的量价和 VWAP，如何理解分时变化？',
  '次日走势':'请分析次日走强和走弱的条件。依据不足时不判断方向。',
  '多空分析':'分别列出看多与看空证据，指出哪一点最值得核对。'
}
function isReading(){return document.body.classList.contains('reading')}
function readerChanged(on){
  if(on&&!$('#analysis')){send('reader',{expanded:false});return}
  document.body.classList.toggle('reading',on)
  const b=$('#expandStudy')
  if(b)b.textContent=on?'收回面板':'展开阅读'
}
function resetReadingScroll(){
  $('article').scrollTop=0
  if($('.studyBody'))$('.studyBody').scrollTop=0
}
function focusQuestion(){
  changeStudyTab(0);$('#question').focus()
}
function freshStock(){
  const id=$('#analysis').dataset.id
  ai.results.delete(id);ai.questions.delete(id);journal.errors.delete(id)
  analysis(id);focusQuestion()
}
function stockSignal(p,label){
  const price=p?.收盘??p?.最新价
  const a=p?.MA5,b=p?.MA10
  const ok=[price,a,b].every(Number.isFinite)
  const trend=!ok?'样本不足':price>a&&a>b?'偏强':price<a&&a<b?'偏弱':'交错'
  const color=trend==='偏强'?'up':trend==='偏弱'?'down':'dim'
  return `<div><small>${label}</small><strong class="${color}">${trend}</strong><small>RSI ${fmt(p?.RSI6)}</small></div>`
}
function paintQuoteStudy(box,d){
  const q=box.quote,s=box.stock
  const levels=[['压力',d.压力参考?.价],['现价',q.price],['VWAP',d.VWAP],['支撑',d.支撑参考?.价]]
  const labels=levels.map(([k,v])=>`<div><small>${k}</small><strong>${v==null?'—':k==='VWAP'?v.toFixed(3):readable(v)}</strong></div>`).join('')
  const html=`<div class="studyMetrics">
    <div class="spread"><h4>多周期信号</h4><small title="收盘或最新价 ＞ MA5 ＞ MA10 为偏强，反向为偏弱">价格 / MA5 / MA10</small></div>
    <div class="cycleStrip">${stockSignal(d.五分钟,'5 分钟')}${stockSignal(d.十五分钟,'15 分钟')}${stockSignal(s,'日线')}</div>
    <div class="levelStrip">${labels}</div>
    <details><summary>查看依据与局限</summary><p>${aiSummary(s)} 收盘或最新价高于 MA5 且 MA5 高于 MA10 时标记偏强，反向为偏弱。参考位取已确认的 5 分钟局部拐点。</p></details></div>`
  box.querySelector('#studyChart').innerHTML=dayChart(q)||'<p>暂无分时图</p>'
  box.querySelector('#studyMetrics').innerHTML=html
  const compact=box.querySelector('#compactMetrics')
  if(compact)compact.innerHTML=html
}
function updateStockComparison(){
  const el=$('#priceChange')
  if(!el)return
  const id=$('#analysis').dataset.id
  const r=ai.results.get(id)||journal.rows.find(x=>x.id===id)
  if(!r){el.hidden=true;return}
  el.hidden=false
  const q=quotes[id],c=failed.has(id)?null:StockReports.comparison(r,q)
  const key=[r.created,q?.ms,q?.price,!!c,!!ai.pending].join('|')
  if(el.dataset.key===key)return
  el.dataset.key=key
  el.classList.toggle('shifted',!!c?.changed)
  const canRepeat=ai.ready&&!ai.pending&&r.profile===profileKey()
  el.innerHTML=`<div class="spread"><small>${ai.results.has(id)?'相对本次分析':'相对最近报告'}</small>${stockDiff(r)}</div>
    ${c?.changed?`<div class="spread"><small class="gold">${q.date!==r.time.slice(0,10)?'已换交易日':'价格变动达到 1%'} · ${q.time}</small>
      ${canRepeat?'<button class="link" onclick="runAnalysis(true)">重新分析 · 1 次请求</button>':''}</div>`:''}`
}
function stockConversation(id){
  return StockReports.chain(journal.rows,ai.results.get(id),id,profileKey())
}
function analysis(id=selected,page=0){
  const q=quotes[id],s=snapshot(points(id),E.live(q))
  if(!s){toast('暂时没有行情');return}
  const res=ai.results.get(id),pending=ai.pending,problem=journal.errors.get(id)
  const mine=pending?.id===id,ctx=stockConversation(id),follow=!!ctx.length
  const disabled=!!pending||!ai.ready||failed.has(id)
  const actions=`<i></i>${res&&!pending?'<button class="link" onclick="freshStock()">新对话</button>':''}<button id="expandStudy" class="link" onclick="send('reader',{expanded:!isReading()})">${isReading()?'收回面板':'展开阅读'}</button>`
  const prompt=follow?'继续追问，例如和上次相比有什么变化？':'例如，今天的量价配合如何？'
  const quick=Object.keys(stockTopics).map(x=>`<button class="alt" ${pending?'disabled':''} onclick="topic(this)">${x}</button>`).join('')
  const status=mine?'正在分析 '+name(id):'其他分析正在进行'
  modal('个股分析',`<div id="analysis" data-id="${id}">
    <aside class="quoteColumn">
      <div class="quoteHero">
        <div class="spread"><h3>${name(id)} <small>${idText(id)}</small></h3><span class="tag">本地计算</span></div>
        <div class="row quoteNumber"><strong>${readable(s.最新价)}</strong><span class="${tone(s.涨跌幅百分比)}">${pct(s.涨跌幅百分比)}</span><i></i>
        <button class="link" onclick="reloadStudy(this)">${icon('refresh')} 刷新</button></div>
        <small>${s.北京时间} · ${failed.has(id)?'旧报价':s.类型}</small>
        <div id="dayQuick"></div>
      </div>
      <div class="readerOnly"><div id="studyChart"></div><div id="studyMetrics"></div></div>
    </aside>
    <div class="talkColumn">
      <div class="segment dayTabs">${['综合研判','分时量价','做 T 测算','历史'].map((label,i)=>`<button onclick="changeStudyTab(${i})">${label}</button>`).join('')}</div>
      <div class="studyBody">
        <div data-view="1" hidden><div id="dayTrend"></div><button class="alt wide big mt" onclick="changeStudyTab(2)">测算往返费用 ›</button></div>
        <div data-view="2" hidden>${feeForm(id,q)}<button class="alt wide big mt" onclick="dayButton()">带入做 T 问题 ›</button></div>
        <div data-view="3" hidden id="stockHistory">${stockHistoryList(id)}</div>
        <div data-view="0">
          <div id="priceChange" hidden></div>
          ${problem?'<p class="danger">'+esc(problem)+'</p>':''}
          ${res?`<div id="report">${reportBody(res)}</div>`:''}
          ${res?'<details class="compactDetails"><summary>查看多周期信号和关键价位</summary><div id="compactMetrics"></div></details>':'<div id="compactMetrics"></div>'}
          ${res?'':'<div class="readerIntro"><h3>行情摘要</h3><p>'+aiSummary(s)+'</p><small>本机计算 · 选择下方问题或直接输入</small></div>'}
          <div class="spread askHead"><h4>${follow?'继续追问':'快捷提问'}</h4><small class="activeModel">${esc(aiLabel())}</small>
          </div>
          ${follow&&ctx.length>1?`<details class="priorTurns"><summary>此前 ${ctx.length-1} 轮问答</summary>${ctx.slice(0,-1).map(x=>'<p>'+esc(x.问题)+'</p><div>'+esc(StockReports.parse(x.回答).items[0][1])+'</div>').join('')}</details>`:''}
          <div class="row aiTopics">${quick}</div>
          ${!ai.ready?'<p class="hint">请在「设置 → 全局 AI 设置」配置模型。</p>':''}
        </div>
      </div>
      <div class="askBottom" data-view="0">
        ${pending?`<div class="spread"><span class="dim">${status}…</span>${mine?'<button class="alt" onclick="cancelAnalysis()">停止等待</button>':''}</div>`:
        `<form onsubmit="event.preventDefault();runAnalysis()">
          <textarea id="question" rows="2" maxlength="360" placeholder="${prompt}" oninput="ai.questions.set('${id}',this.value)" ${!ai.ready?'disabled':''}>${esc(ai.questions.get(id)||'')}</textarea>
          <button id="runAI" class="primary" ${disabled?'disabled':''}>${!ai.ready?'未配置':failed.has(id)?'待刷新':follow?'追问':'分析'}</button></form>`}
        <details class="privacy"><summary>${follow?'带入本股最近 '+ctx.length+' 轮 · ':''}手动发送 · 可能计费 · 问答保存到本机</summary>
          <p>发送本股代码、名称、最多 30 根日 K、分时与分钟指标、每股测算摘要及问题。${follow?'包括当前对话的历史问答。':''}不读取持仓或测算股数。${ai.provider==='custom'?'发送至 '+esc(new URL(ai.catalog.custom.address).host)+'。':esc(aiLabel())} 历史保存在本机明文文件，可逐条删除。</p></details>
      </div>
    </div>
  </div>`,actions)
  const box=$('#analysis')
  box.quote=q;box.stock=s
  changeStudyTab(page)
  fillIntraday(box)
  updateStockComparison()
  box.loaded=loadDayContext(id).then(()=>fillIntraday(box))
}
function topic(btn){
  const id=$('#analysis').dataset.id,text=stockTopics[btn.textContent]
  if(!$('#question')||$('#question').readOnly)return
  $('#question').value=text;ai.questions.set(id,text)
  $('#question').focus()
}
async function runAnalysis(repeat=false){
  if(ai.pending||!ai.ready)return
  const box=$('#analysis'),id=box.dataset.id,btn=$('#runAI')
  if(!btn||btn.disabled)return
  const ref=ai.results.get(id)||journal.rows.find(x=>x.id===id)
  const question=(repeat?ref?.question:$('#question').value.trim())||'请概括近期走势、关键价格区间和风险。'
  if(/sk-[a-zA-Z0-9_-]{12,}/.test(question)){toast('问题中疑似含有密钥，请移除');return}
  const field=$('#question')
  field.readOnly=true
  btn.disabled=true;btn.textContent='核对中'
  const profile=profileKey()
  try{
    await box.loaded
    if(!box.isConnected)return
    if(repeat||ai.results.has(id)||quotes[id].ms!==box.quote.ms||E.clock().open&&!E.live(quotes[id])){
      const raw=await ask('quote',[id])
      const latest=E.parse(raw)[id]
      if(!box.isConnected)return
      if(!latest){toast('新报价获取失败，未提交分析');return}
      if(latest.ms>=quotes[id].ms){quotes[id]=latest;failed.delete(id)}
      await history(id)
      if(!box.isConnected)return
      await loadDayContext(id)
    }
    if(!box.isConnected||ai.pending||!ai.ready||profile!==profileKey())return
    const q=quotes[id],stock=snapshot(points(id),E.live(q))
    if(!stock||failed.has(id)){toast('行情暂不可用，请刷新');return}
    const day=dayPayload(id,q,dayContext(id,q))
    if(stock.日线.length<6&&!day.分时可用&&!day.五分钟&&!day.十五分钟){toast('日线与分时均不足，请刷新');return}
    if(day.做T假设===null){changeStudyTab(2);toast('请先检查做 T 测算输入');return}
    const turns=repeat?[]:stockConversation(id)
    const input=StockReports.input({行情:stock,日内分析:day,问题:question},turns)
    if(!input)return toast('数据过长，请缩短问题后重试')
    ai.pending={token:++seq,id,name:q.name,price:q.price,time:stock.北京时间,profile,model:aiLabel(),question,
      parent:input.历史问答.length?ai.results.get(id).created:null}
    journal.errors.delete(id)
    if(!repeat&&$('#question').value.trim()===question)ai.questions.delete(id)
    analysis(id)
    sendModelRequest(ai.pending,input)
  }finally{
    if(btn.isConnected){field.readOnly=false;btn.disabled=false;btn.textContent=ai.results.has(id)?'追问':'分析'}
  }
}
function cancelAnalysis(){
  const id=$('#analysis').dataset.id
  if(ai.pending?.id!==id)return
  ai.questions.set(id,ai.pending.question)
  ai.pending=null;send('cancelAI');analysis(id)
  toast('已停止等待，已发出的请求仍可能计费')
}
function aiResult(token,ok,text){
  const pending=ai.pending
  if(!pending||pending.token!==token)return
  const id=pending.id
  ai.pending=null
  if(pending.scope==='research')finishResearch(pending,ok,text)
  else if(pending.scope==='review')finishBoardAI(pending,ok,text)
  else {
    if(tab>=10&&tab<=13)render()
    if(ok)rememberStock(pending,text)
    else {journal.errors.set(id,text);ai.questions.set(id,pending.question)}
    if($('#analysis')?.dataset.id!==id)toast(name(id)+(ok?' 分析完成':' 分析失败'))
  }
  const shown=$('#analysis')
  if(shown)analysis(shown.dataset.id,+shown.dataset.page)
}
