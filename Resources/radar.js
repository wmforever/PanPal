'use strict'
function observations(){
  const now=Date.now()
  return tracked().map(id=>{
    const q=failed.has(id)?null:quotes[id]
    return {id,q,live:E.live(q,now),...(q?Stats.observe(q,intraday(id),state.radar):{})}
  })
}
function scanRadar(hasAlert){
  if(!state.on||!state.radar.on)return
  const events=[]
  for(const row of observations()){
    if(!row.live)continue
    const {id,q}=row,mem=state.radarMemory[id]??={}
    for(const signal of Stats.events(q,row,state.radar,mem,Date.now())){
      events.push({radar:true,id,time:q.date+' '+q.time,name:q.name,text:signal.label+' · '+signal.detail,price:readable(q.price)+'  '+pct(q.pct)})
    }
  }
  if(!events.length)return
  state.logs=[...events,...state.logs].slice(0,120)
  const first=events[0]
  if(!hasAlert)say(first.name+'  '+first.price+'\n'+first.text.replace(' 分钟量为前段 ',' 分钟 ')+(events.length>1?' 等 '+events.length+' 条':''),15000)
}
function flipRadar(){
  state.radar.on=!state.radar.on
  save();render()
}
function radarSettings(){
  const c=state.radar
  const flag=(key,label)=>`<label class="line">${label}<i></i><input type="checkbox" id="rd${key}" ${c[key]?'checked':''}></label>`
  const number=(key,label,min,max,step)=>`<label>${label}<input required type="number" id="rd${key}" step="${step}" min="${min}" max="${max}" value="${c[key]}"></label>`
  modal('异动设置',`<form id="radarForm">
    <div class="portfolioForm"><label>观察时长（分钟）<select id="rdminutes" class="wide">${[1,3,5,10,15].map(n=>'<option '+(n===c.minutes?'selected':'')+'>'+n+'</option>').join('')}</select></label>
    ${number('cooldown','同类冷却（分钟）',1,120,1)}
    ${number('pct','急涨急跌幅度（%）',0.1,50,0.1)}
    ${number('multiple','放量倍数',1.1,100,0.1)}</div>
    ${flag('move','急涨和急跌')}${flag('volume','突然放量')}${flag('limit','触及涨停和开板')}
    <p class="hint">放量比较同一交易时段内相邻两段完整分钟的成交量。触板只看最新价是否达到涨停价，无法确认封单或捕获两次轮询之间的变化。</p>
    <p class="danger" id="radarError"></p><button class="primary big wide mt">保存设置</button></form>`)
  $('#radarForm').onsubmit=e=>{
    e.preventDefault()
    const next={...c}
    for(const k of ['minutes','pct','multiple','cooldown'])next[k]=+$('#rd'+k).value
    for(const k of ['move','volume','limit'])next[k]=$('#rd'+k).checked
    if(!next.move&&!next.volume&&!next.limit){$('#radarError').textContent='至少选择一种异动，或在雷达页关闭监控。';return}
    if(c.minutes!==next.minutes||c.pct!==next.pct||c.multiple!==next.multiple){
      for(const m of Object.values(state.radarMemory))for(const k of ['up','down','vol'])delete m.active[k]
    }
    state.radar=next;save();dismiss();toast('异动设置已保存')
  }
}
function radarPage(){
  const c=state.radar,rows=observations().sort((a,b)=>+b.live-+a.live||Math.abs(b.move||0)-Math.abs(a.move||0))
  const triggers=[c.move?'涨跌幅 ±'+c.pct+'%':'',c.volume?'放量 ≥ '+c.multiple+' 倍':'',c.limit?'触板 / 开板':''].filter(Boolean)
  const info=!state.on?'全局监控已暂停':!c.on?'雷达已关闭':!E.clock().open?'盘外快照':rows.filter(r=>r.live).length+' 只报价有效'
  const recent=state.logs.filter(l=>l.radar).slice(0,10)
  return `<div class="spread mb"><h3>异动雷达</h3>${toggle(c.on,'flipRadar()')}<i></i><button class="link" onclick="radarSettings()">异动设置</button></div>
    <div class="portfolioSummary mb"><div class="spread"><strong>自选和持仓 · ${rows.length} 只</strong><span class="tag">${info}</span></div>
    <p>${triggers.join('　')}</p><small>交易时段每 ${state.seconds} 秒刷新 · 同股同类冷却 ${c.cooldown} 分钟</small></div>
    <div class="spread section"><h3>近期异动</h3><button class="link" onclick="go(7)">全部记录 ›</button></div>
    <div class="card pad">${recent.map(l=>`<div class="line"><div><b>${esc(l.name)}</b>　${esc(l.text)}<br><small>${l.time.slice(5)}　${l.price}</small></div></div>`).join('')||'<small>暂无异动</small>'}</div>
    <div class="spread section"><h3>监控列表</h3><small>按 ${c.minutes} 分钟涨跌幅绝对值排序</small></div>
    <div class="card radarRows"><div class="radarRow dim"><span>股票 / 报价</span><span>最新价</span><span>${c.minutes} 分钟</span><span>量倍数</span></div>
    ${rows.map(r=>`<div class="radarRow"><div><b>${esc(r.q?.name||state.holdings[r.id]?.name||state.names[r.id]||r.id)}</b><small>${r.q?(r.live?'':r.q.date.slice(5)+' ')+r.q.time:'缺少报价'}</small></div>
    <div>${readable(r.q?.price)}${r.sealed?'<small class="up">涨停价</small>':''}</div><b class="${tone(r.move)}">${pct(r.move)}</b><span class="${r.multiple>=c.multiple?'gold':''}">${r.multiple!=null?fmt(r.multiple)+'×':'—'}</span></div>`).join('')||'<p class="pad">请先添加自选或持仓。</p>'}</div>`
}
