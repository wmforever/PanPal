'use strict'
// Render the panel's select controls inside WebKit, including their option lists.
const Pickers=(()=>{
  let open=null,dirty=false
  const arrow='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  function enhance(root){
    for(const source of root.querySelectorAll('select')){
      const trigger=document.createElement('button')
      trigger.type='button'
      trigger.className='picker '+source.className
      if(source.id)trigger.id=source.id
      trigger.style.cssText=source.style.cssText
      trigger.setAttribute('aria-haspopup','listbox')
      trigger.setAttribute('aria-expanded','false')
      trigger.disabled=source.disabled
      const label=document.createElement('span')
      trigger.append(label)
      trigger.insertAdjacentHTML('beforeend',arrow)
      const options=[...source.options].filter(o=>!o.disabled).map(o=>({value:o.value,label:o.text}))
      const initial=source.selectedOptions[0]?.text||''
      const sync=()=>{
        label.textContent=options.find(o=>o.value===trigger.value)?.label??initial
        trigger.title=label.textContent
        trigger.setAttribute('aria-label',[source.getAttribute('aria-label'),label.textContent].filter(Boolean).join(' '))
      }
      trigger.value=source.value
      sync()
      const change=source.onchange
      trigger.addEventListener('change',e=>{
        sync()
        change?.call(trigger,e)
      })
      trigger.addEventListener('click',()=>show(trigger,options))
      trigger.addEventListener('keydown',e=>{
        if(['ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault()
          show(trigger,options)
        }
      })
      source.replaceWith(trigger)
    }
  }
  function close(restore=true){
    if(!open)return
    const {trigger,layer}=open
    open=null
    layer.remove()
    trigger.setAttribute('aria-expanded','false')
    trigger.removeAttribute('aria-controls')
    if(restore&&trigger.isConnected)trigger.focus({preventScroll:true})
    if(dirty){dirty=false;queueMicrotask(()=>{if(trigger.isConnected)render()})}
  }
  function show(trigger,options){
    if(trigger.disabled||!options.length)return
    close(false)
    const layer=document.createElement('div')
    layer.className='pickerLayer'
    const list=document.createElement('div')
    list.className='pickerList'+(trigger.classList.contains('boardDate')?' dateList':'')
    list.id='activePicker';list.tabIndex=-1
    list.setAttribute('role','listbox')
    list.setAttribute('aria-label',trigger.getAttribute('aria-label')||'选项')
    trigger.setAttribute('aria-expanded','true')
    trigger.setAttribute('aria-controls',list.id)
    const selected=options.findIndex(o=>o.value===trigger.value)
    const choose=i=>{
      const next=options[i].value
      close()
      if(trigger.value!==next){
        trigger.value=next
        trigger.dispatchEvent(new Event('change',{bubbles:true}))
      }
    }
    const rows=options.map((opt,i)=>{
      const row=document.createElement('div')
      row.id='choice'+i;row.setAttribute('role','option')
      row.setAttribute('aria-selected',String(i===selected))
      const name=document.createElement('span')
      name.textContent=opt.label;row.append(name)
      if(i===selected)row.insertAdjacentHTML('beforeend','<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8l4 4 8-8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>')
      row.onclick=()=>choose(i)
      row.onmousemove=()=>mark(i,false)
      list.append(row)
      return row
    })
    layer.append(list);document.body.append(layer)
    open={trigger,layer}
    layer.onclick=e=>{if(e.target===layer)close()}
    const r=trigger.getBoundingClientRect(),pad=9
    // Reserve checkmark space even when the longest label isn't selected.
    const content=Math.max(...rows.map(row=>row.firstChild.scrollWidth))
    const w=Math.min(innerWidth-2*pad,Math.max(r.width,content+68,110))
    const above=r.top-64,below=innerHeight-r.bottom-15
    list.style.width=w+'px'
    const up=below<list.offsetHeight&&above>below
    list.style.maxHeight=Math.max(48,Math.min(334,up?above:below))+'px'
    const x=Math.max(pad,Math.min(r.left>innerWidth/2?r.right-w:r.left,innerWidth-w-pad))
    list.style.left=x+'px'
    list.style.top=(up?r.top-list.offsetHeight-5:r.bottom+5)+'px'
    let index=-1
    function mark(i,scroll=true){
      if(i===index)return
      rows[index]?.classList.remove('highlight')
      index=i;const row=rows[index]
      row.classList.add('highlight')
      list.setAttribute('aria-activedescendant',row.id)
      if(scroll){
        const y=row.offsetTop
        if(y<list.scrollTop+5)list.scrollTop=y-5
        if(y+row.offsetHeight>list.scrollTop+list.clientHeight-5)list.scrollTop=y+row.offsetHeight-list.clientHeight+5
      }
    }
    list.focus({preventScroll:true})
    mark(Math.max(0,selected))
    list.onkeydown=e=>{
      e.stopPropagation()
      if(e.key==='Tab'){close();return}
      e.preventDefault()
      switch(e.key){
        case 'Escape':close();break
        case 'Enter':case ' ':choose(index);break
        case 'ArrowDown':mark(Math.min(index+1,rows.length-1));break
        case 'ArrowUp':mark(Math.max(index-1,0));break
        case 'Home':mark(0);break
        case 'End':mark(rows.length-1);break
      }
    }
  }
  function defer(root){
    if(open&&root.contains(open.trigger)){dirty=true;return true}
    return false
  }
  window.addEventListener('blur',()=>close(false))
  window.addEventListener('resize',()=>close(false))
  return {enhance,close,defer}
})()
