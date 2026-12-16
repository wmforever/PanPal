'use strict'
let companions=[],buddy={id:'pet',label:'黑猫'},petMinutes=0,petPeriods=[],panelName='小盘友'
function syncCompanions(list,id,minutes,allowed,title){
  companions=list;buddy=list.find(p=>p.id===id)||list[0];petMinutes=minutes;petPeriods=allowed;panelName=title
  $('header strong').textContent=title
  $('header strong').title=title
  document.querySelectorAll('header img,.empty img,#petEntry img,#petStage img').forEach(img=>{
    if(img.getAttribute('src')!==buddy.id+'.svg')img.src=buddy.id+'.svg'
    img.alt=buddy.label
  })
  if($('#petCurrent'))$('#petCurrent').textContent=petDescription()
  if($('#petStage')){
    $('#petStage b').textContent=buddy.label
    $('#petStage small').textContent=buddy.detail
    $('#petStage').dataset.pet=buddy.id
    document.querySelectorAll('#petChoices button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===buddy.id)))
    document.querySelectorAll('#rotationOptions button').forEach(b=>b.setAttribute('aria-pressed',String(+b.value===minutes)))
  }
}
function petDescription(){return buddy.label+' · '+(petMinutes?'每 '+petMinutes+' 分钟轮换':'手动切换')}
function petEntry(){
  return `<button id="petEntry" class="wide" onclick="openCompanions()"><img src="${buddy.id}.svg" alt="">
    <span><b>桌面宠物与名称</b><small id="petCurrent">${petDescription()}</small></span><i></i><span class="link">更换 ›</span></button>`
}
function openCompanions(){
  modal('桌面宠物',`<div id="petStage" data-pet="${buddy.id}">
    <svg viewBox="0 0 360 155" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 112L26 96L44 101L88 65L134 87L160 72L213 93L254 47L279 61L305 29L324 43L360 17" stroke="currentColor" stroke-width="1.5" fill="none"/>
      <g fill="currentColor"><circle cx="88" cy="65" r="3"/><circle cx="305" cy="29" r="3"/><path d="M55 25l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM279 92l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/></g>
    </svg>
    <img src="${buddy.id}.svg" alt="${buddy.label}">
    <div aria-live="polite"><b>${buddy.label}</b><small>${buddy.detail}</small></div>
    </div>
    <div id="petChoices">${companions.map(p=>`<button data-id="${p.id}" aria-pressed="${p.id===buddy.id}" onclick="send('companion',{id:this.dataset.id})"><img src="${p.id}.svg" alt="">${p.label}</button>`).join('')}</div>
    <div class="spread mt"><h4>自动轮换</h4><small>按上方顺序切换</small></div>
    <div id="rotationOptions">${petPeriods.map(t=>`<button value="${t}" aria-pressed="${t===petMinutes}" onclick="send('rotation',{minutes:+this.value})">${t?t+' 分':'关闭'}</button>`).join('')}</div>
    <form id="titleForm" class="line"><label for="petTitle">面板名称</label><input id="petTitle" type="text" placeholder="小盘友" value="${esc(panelName)}" autocomplete="off"><button class="primary" type="submit">保存</button></form>
    <small>最多 6 个字，留空恢复默认。右键桌面宠物也能随时切换。</small>
    <button class="alt big wide mt" onclick="settings()">返回设置</button>`)
  $('#titleForm').onsubmit=e=>{
    e.preventDefault()
    const title=$('#petTitle').value.trim().normalize()
    if([...title].length>6)return toast('面板名称最多 6 个字')
    send('panelTitle',{title})
  }
  $('article').scrollTop=0
}
async function verifyCompanions(must){
  const waitFor=async(condition,label)=>{
    for(let i=0;i<100&&!condition();i++)await new Promise(resolve=>setTimeout(resolve,25))
    must(condition(),label)
  }
  const before=JSON.stringify(state)
  settings();$('#petEntry').click()
  const cards=Array.from(document.querySelectorAll('#petChoices button'))
  must(cards.length===companions.length&&cards.length>=5,'companion choices')
  for(const card of cards){
    card.click()
    await waitFor(()=>buddy.id===card.dataset.id&&$('#petStage img').naturalWidth>0&&$('header img').naturalWidth>0,'load '+card.dataset.id)
    must(card.getAttribute('aria-pressed')==='true'&&$('#petStage img').getAttribute('src')===buddy.id+'.svg','preview')
  }
  $('#rotationOptions button[value="5"]').click()
  await waitFor(()=>petMinutes===5,'enable rotation')
  send('testCompanionRotation')
  await waitFor(()=>buddy.id===companions[0].id,'rotation wraps')
  $('#rotationOptions button[value="0"]').click()
  await waitFor(()=>petMinutes===0,'manual mode')
  $('#petTitle').value='盯盘小伙伴'
  $('#titleForm button').click()
  await waitFor(()=>$('header strong').textContent==='盯盘小伙伴','title change')
  must($('header').scrollWidth<=$('header').clientWidth+1,'header fit')
  $('#petTitle').value=''
  $('#titleForm button').click()
  await waitFor(()=>panelName==='小盘友','reset title')
  must(before===JSON.stringify(state),'companion choices separate from holdings')
  dismiss()
  send('log',{text:'Pet selector, rotation, reset, name and state isolation passed'})
}
