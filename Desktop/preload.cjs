const {contextBridge,ipcRenderer}=require('electron')
const send=message=>ipcRenderer.send('panpal',message)
contextBridge.exposeInMainWorld('webkit',{messageHandlers:{app:{postMessage:send}}})
window.addEventListener('DOMContentLoaded',()=>{
  if(location.pathname.endsWith('/pet.html')){
    let down=false
    window.addEventListener('pointerdown',e=>{
      if(e.button!==0)return
      e.preventDefault()
      down=true
      e.target.setPointerCapture(e.pointerId)
      send({type:'grab'})
    })
    window.addEventListener('pointermove',()=>{if(down)send({type:'move'})})
    window.addEventListener('pointerup',()=>{if(down)send({type:'drop'});down=false})
    window.addEventListener('pointercancel',()=>{down=false})
    window.addEventListener('contextmenu',e=>{e.preventDefault();send({type:'menu'})})
  }else{
    document.body.classList.add('desktop')
    for(const b of document.querySelectorAll('.scaleTools button'))b.title=b.title.replace('⌘','Ctrl+')
  }
})
