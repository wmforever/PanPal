'use strict'
const PriceAlerts=(()=>{
  const engine=typeof module==='undefined'?Engine:require('./core')
  const label=op=>op==='ge'?'涨到':'跌到'
  const price=v=>v.toFixed(Math.abs(v*100-Math.round(v*100))>0.000001?3:2)
  const describe=p=>label(p.op)+' '+price(p.value)+' 元'
  const reached=(op,v,p)=>op==='ge'?p>=v:p<=v
  function validate(parts,channels){
    if(!parts.length)return '请填写至少一个目标价'
    for(const part of parts){
      const v=part.value
      if(!Number.isFinite(v)||v<=0||v>1000000||Math.abs(v*1000-Math.round(v*1000))>1e-6)
        return label(part.op)+'价格须大于 0，最多三位小数'
    }
    const upper=parts.find(p=>p.op==='ge'),lower=parts.find(p=>p.op==='le')
    if(upper&&lower&&lower.value>=upper.value)return '涨到价格必须高于跌到价格'
    if(!channels.bubble&&!channels.system&&!channels.sound)return '请至少选择一种提醒方式'
    return ''
  }
  function make(id,parts,channels,once,old){
    return {id,quick:true,any:true,on:true,channels,once,parts:parts.map(({op,value})=>{
      const existing=old?.parts.find(p=>p.op===op&&p.value===value)
      const part={key:'price',op,value}
      // Changing delivery settings alone must not re-trigger a sustained condition.
      if(existing&&old.on&&!existing.done&&old.once===once)return {...existing}
      return part
    })}
  }
  function flip(rule){
    rule.on=!rule.on
    if(rule.on){
      const restart=rule.parts.every(p=>p.done)
      for(const p of rule.parts){
        if(restart)delete p.done
        delete p.active;delete p.stamp
      }
    }
  }
  function scan(rule,q,now=Date.now()){
    if(!rule.on||!q||q.id!==rule.id||!(q.price>0&&Number.isFinite(q.price))||!engine.live(q,now))return []
    const events=[]
    for(const p of rule.parts){
      if(p.done||q.ms<=p.stamp)continue
      const hit=reached(p.op,p.value,q.price)
      p.stamp=q.ms
      if(hit&&!p.active){
        events.push({time:q.date+' '+q.time,name:q.name,text:describe(p),price:price(q.price)+' 元',id:q.id})
        if(rule.once)p.done=true
      }
      p.active=hit
    }
    if(rule.parts.every(p=>p.done))rule.on=false
    return events
  }
  return {label,price,describe,reached,validate,make,flip,scan}
})()
if(typeof module!=='undefined')module.exports=PriceAlerts

const priceChannels={bubble:'宠物气泡',system:'系统通知',sound:'声音提醒'}
let permissionState='unknown',permissionToken=0
function checkPricePermission(request){
  permissionToken=++seq
  if(request)permissionState='waiting'
  send('pricePermission',{token:permissionToken,request})
  updatePriceForm()
}
function pricePermission(token,status){
  if(token!==permissionToken)return
  permissionState=status
  updatePriceForm()
}
function quickPrice(id=selected){
  if(!state.ids.length)return addStock()
  if(!state.ids.includes(id))id=watchOrder()[0]
  draft=null
  const old=state.rules.find(r=>r.quick&&r.id===id)
  const channels=old?.channels||{bubble:true}
  const side=op=>{
    const p=old?.parts.find(x=>x.op===op)
    const label=PriceAlerts.label(op)
    return `<div class="priceSide">
      <label for="price-${op}" class="${op==='ge'?'up':'down'}">${op==='ge'?'↗':'↘'} ${label}提醒</label>
      <div class="targetInput"><input id="price-${op}" type="number" min="0.001" max="1000000" step="0.001" placeholder="输入价格" value="${p?PriceAlerts.price(p.value):''}" oninput="targetChanged('${op}')"><span>元</span></div>
      <input type="checkbox" role="switch" class="targetSwitch" id="use-${op}" aria-label="启用${label}提醒" ${p&&!p.done?'checked':''} onchange="updatePriceForm()">
      <small id="distance-${op}"></small></div>`
  }
  modal('快捷价格提醒',`<form id="priceForm" data-stock="${id}" novalidate>
    <div class="priceStock"><select id="priceID" class="wide" aria-label="提醒股票" onchange="quickPrice(this.value)">${options(id)}</select>
    <div class="spread"><span id="priceNow"></span><small id="priceTime"></small></div></div>
    <div class="priceSides">${side('ge')}${side('le')}</div>
    <div class="spread"><h4>提醒方式</h4><button class="link" type="button" id="tryNotice" onclick="testPriceNotice()">试一下</button></div>
    <div class="channelRow">${Object.entries(priceChannels).map(([k,v])=>`<label><input id="price-${k}" type="checkbox" ${channels[k]?'checked':''} onchange="channelChanged(this)">${v}</label>`).join('')}</div>
    <p id="permissionHint" class="hint" hidden></p>
    <h4 class="mt">提醒频率</h4>
    <div class="segment priceFrequency">${['仅一次','每次到达'].map((title,i)=>`<button type="button" aria-pressed="${i===0?!!old?.once:!old?.once}" onclick="setPriceFrequency(${i===0})">${title}</button>`).join('')}</div>
    <p class="hint" id="frequencyHint"></p><p id="priceError" role="status"></p>
    <button id="savePrice" type="submit" class="primary wide big">保存提醒</button>
    <button class="link wide mt" type="button" onclick="advancedPriceRule()">涨跌幅、指标与组合条件 ›</button></form>`)
  $('#priceForm').onsubmit=e=>{e.preventDefault();commitPrice()}
  $('article').scrollTop=0
  setPriceFrequency(!!old?.once)
  if(permissionState!=='waiting')checkPricePermission(false)
}
function advancedPriceRule(){
  const id=$('#priceForm').dataset.stock
  edit();draft.id=id;editor()
}
function targetChanged(op){
  const field=$('#price-'+op)
  $('#use-'+op).checked=field.value!==''||field.validity.badInput
  updatePriceForm()
}
function setPriceFrequency(once){
  $('#priceForm').dataset.once=String(once)
  document.querySelectorAll('.priceFrequency button').forEach((b,i)=>{
    const active=once===(i===0)
    b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active))
  })
  $('#frequencyHint').textContent=once?'上下限各提醒一次，触发后该方向自动停用。':'首次达到或越过就提醒。离开触发区后再次达到才重报。'
  updatePriceForm()
}
function channelChanged(input){
  if(input.id==='price-system'&&input.checked)checkPricePermission(true)
  else updatePriceForm()
}
function priceSettings(){
  const form=$('#priceForm'),id=form.dataset.stock
  const parts=['ge','le'].filter(op=>$('#use-'+op).checked).map(op=>({op,value:$('#price-'+op).valueAsNumber}))
  const channels=Object.fromEntries(Object.keys(priceChannels).map(k=>[k,$('#price-'+k).checked]))
  return {id,parts,channels,once:form.dataset.once==='true'}
}
function updatePriceForm(){
  if(!$('#priceForm'))return
  const {id,parts,channels}=priceSettings(),q=quotes[id]
  const price=q?.price,old=state.rules.find(r=>r.id===id&&r.quick)
  $('#priceNow').textContent=price?'最新价 '+readable(price)+' 元':'暂无报价'
  $('#priceTime').textContent=q?(failed.has(id)?'旧报价 · ':E.live(q)?'':'快照 · ')+q.date.slice(5)+' '+q.time:'等待行情'
  for(const op of ['ge','le']){
    const field=$('#price-'+op),target=parts.find(p=>p.op===op)
    const hint=$('#distance-'+op)
    field.classList.toggle('targetOff',!target&&!!field.value)
    const done=old?.parts.some(p=>p.op===op&&p.done&&p.value===field.valueAsNumber)
    hint.textContent=!target?done?'已触发，开启可重设':field.value?'未启用':'可单独设置其中一个方向':
      !(target.value>0&&price)?'':PriceAlerts.reached(op,target.value,price)?'报价已满足，下一次有效检查可能触发':
      '相对最新价 '+pct(100*(target.value/price-1))
  }
  const blocked=channels.system&&permissionState!=='allowed'
  const info=$('#permissionHint')
  info.hidden=!blocked
  info.textContent=permissionState==='waiting'?'正在检查系统通知权限…':permissionState==='denied'?'通知被禁用。请在系统通知设置中允许小盘友发送通知，或取消勾选系统通知。':'请重新勾选系统通知以检查权限。'
  const issue=PriceAlerts.validate(parts,channels)
  $('#priceError').textContent=issue||(!state.on?'监控已暂停，开启后生效。':'')
  $('#savePrice').disabled=!!issue||blocked
  $('#tryNotice').disabled=blocked||!Object.values(channels).some(Boolean)
  return !issue&&!blocked
}
function commitPrice(){
  if(!updatePriceForm())return
  const {id,parts,channels,once}=priceSettings()
  const index=state.rules.findIndex(r=>r.quick&&r.id===id)
  const rule=PriceAlerts.make(id,parts,channels,once,state.rules[index])
  if(index<0)state.rules.unshift(rule)
  else state.rules[index]=rule
  save();dismiss();go(2)
  toast(state.on?'价格提醒已保存':'已保存，开启监控后生效')
  if(state.on&&!busy)refresh()
}
function priceRuleCard(r,i){
  const q=quotes[r.id]
  const actions=Object.entries(priceChannels).filter(([key])=>r.channels[key]).map(([,v])=>v).join(' · ')
  return `<div class="card mb rule quickRule"><div class="spread"><h4>${name(r.id)} <small>${idText(r.id)}</small></h4>${toggle(r.on,'flip('+i+')')}</div>
    <div class="priceBadges">${r.parts.map(p=>`<span class="${p.op==='ge'?'up':'down'}">${PriceAlerts.describe(p)}${p.done?' · 已触发':''}</span>`).join('')}</div>
    <small>${r.once?'每个方向一次':'每次到达'} · ${actions}</small>
    <div class="action mt"><small>${q?(failed.has(r.id)?'旧报价 ':E.live(q)?'最新价 ':'快照 ')+readable(q.price):'等待报价'}</small><i></i>
    <button onclick="quickPrice('${r.id}')">编辑价格</button><button class="danger" onclick="removeRule(${i})">删除</button></div></div>`
}
function announcePrices(events){
  if(!events.length)return false
  const bubbles=events.filter(e=>e.channels.bubble)
  if(bubbles.length){
    const {item}=bubbles[0]
    say(item.name+'  '+item.price+'\n'+item.text+(bubbles.length>1?' 等 '+bubbles.length+' 条':''),15000)
  }
  const notices=events.filter(e=>e.channels.system)
  const sound=events.some(e=>e.channels.sound)
  if(notices.length||sound){
    const {item}=notices[0]||events[0]
    send('priceNotice',{system:!!notices.length,sound,title:item.name+' · '+item.text,
      text:'最新价 '+item.price+'　'+item.time.slice(-8)+(notices.length>1?'，共 '+notices.length+' 条，请查看触发记录':'')})
  }
  return !!bubbles.length
}
function testPriceNotice(){
  const {channels,id}=priceSettings()
  announcePrices([{channels,item:{name:quotes[id]?.name||state.names[id]||id,text:'测试提醒',price:quotes[id]?readable(quotes[id].price)+' 元':'—',time:E.clock().time}}])
  toast('已发送测试，不计入触发记录')
}
function checkPrices(parsed,now=Date.now()){
  if(!state.on)return false
  const events=[]
  for(const rule of state.rules){
    if(!rule.quick)continue
    const q=parsed[rule.id]
    for(const item of PriceAlerts.scan(rule,q,now)){
      state.logs.unshift(item)
      events.push({item,channels:rule.channels})
    }
  }
  if(events.length){state.logs=state.logs.slice(0,120);save()}
  return announcePrices(events)
}
