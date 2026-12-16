'use strict'
const {app,BrowserWindow,Menu,Tray,ipcMain,Notification,screen,shell,safeStorage,dialog}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {pathToFileURL}=require('node:url')
const {market,marketKinds,load,save,aiService}=require('./services.cjs')
const test=process.argv.includes('--desktop-test')
if(test)app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'panpal-test-')))
const dir=app.getPath('userData')
const resource=file=>path.join(__dirname,'..','Resources',file)
const icon=path.join(__dirname,'icon.png')
const pets=[['pet','黑猫','戴着薄荷耳机，敲敲键盘'],['shiba','柴犬','摇摇尾巴，陪你看盘'],['panda','熊猫','捧一杯热茶，慢慢看'],['bunny','垂耳兔','耳朵轻摆，悄悄记笔记'],['fox','小狐狸','举起放大镜，找找新线索']].map(([id,label,detail])=>({id,label,detail}))
const periods=[0,5,15,30,60]
let ui,pet,tray,prefs,ai,paused=false,quitting=false,note='',drag,rotation,reader
const here=w=>w&&!w.isDestroyed()
const invoke=(w,name,...args)=>{
  if(here(w))return w.webContents.executeJavaScript('window.'+name+'?.(...'+JSON.stringify(args)+');void 0').catch(error=>{
    console.error(name,error.message)
    if(test)app.exit(2)
  })
}
const call=(...args)=>invoke(ui,...args)
const current=()=>pets.find(p=>p.id===prefs.id)||pets[0]
const title=()=>prefs.title||'小盘友'
function persist(){save(dir,'preferences',JSON.stringify(prefs))}
function position(w,key,reset=false){
  const {x,y,width,height}=screen.getPrimaryDisplay().workArea
  let b=!reset&&prefs[key]||{}
  const panel=w===ui
  const size=panel?{width:b.width||432,height:b.height||664}:{width:226,height:216}
  let rect={...size,x:b.x??x+width-size.width-(panel?250:10),y:b.y??y+height-size.height-12}
  const area=screen.getDisplayMatching(rect).workArea
  const fit=(n,low,high)=>Math.max(low,Math.min(high,n))
  rect.width=Math.min(area.width,rect.width)
  rect.height=Math.min(area.height,rect.height)
  rect.x=fit(rect.x,area.x,area.x+area.width-rect.width)
  rect.y=fit(rect.y,area.y,area.y+area.height-rect.height)
  w.setBounds(rect)
}
function remember(){
  if(!here(ui)||!here(pet)||test)return
  prefs.panel=reader||ui.getBounds()
  prefs.pet=pet.getBounds()
  persist()
}
function show(w){if(w.isMinimized())w.restore();w.show();w.focus()}
function toggle(w){if(w.isVisible()&&!w.isMinimized())w.hide();else show(w);menu()}
function menu(){
  if(!tray)return
  tray.setToolTip(title()+' · '+current().label)
  const context=Menu.buildFromTemplate([
    {label:title()+(paused?' · 已暂停':' · 监控中'),enabled:false},
    {label:ui.isVisible()?'收起面板':'打开面板',click:()=>toggle(ui)},
    {label:'切换宠物',submenu:pets.map(p=>({label:p.label,type:'radio',checked:p.id===current().id,click:()=>choose(p.id)}))},
    {label:'自动轮换',submenu:periods.map(n=>({label:n?'每 '+n+' 分钟':'关闭',type:'radio',checked:n===prefs.minutes,click:()=>setPeriod(n)}))},
    {label:pet.isVisible()?'隐藏宠物':'显示宠物',click:()=>toggle(pet)},
    {label:paused?'开启监控':'暂停监控',click:()=>call('toggleMonitor')},
    {label:'重置位置',click:()=>{expand(false);zoom(0);position(ui,'panel',true);position(pet,'pet',true);pet.showInactive();show(ui);remember();menu()}},
    {type:'separator'},{label:'退出'+title(),click:()=>app.quit()}
  ])
  tray.setContextMenu(context)
  return context
}
function sync(){
  invoke(pet,'setCompanion',current().id,current().label)
  call('syncCompanions',pets,current().id,prefs.minutes,periods,title())
  ui.setTitle(title())
  menu()
}
function cycle(){choose(pets[(pets.indexOf(current())+1)%pets.length].id)}
function schedule(){
  clearTimeout(rotation)
  if(prefs.minutes)rotation=setTimeout(cycle,prefs.minutes*60000)
}
function choose(id){
  if(!pets.some(p=>p.id===id))return
  prefs.id=id;persist();schedule();sync()
}
function setPeriod(n){
  if(!periods.includes(n))return
  prefs.minutes=n;persist();schedule();sync()
}
function zoom(step){
  if(reader)return
  const old=prefs.zoom||100
  const n=step===0?100:Math.max(70,Math.min(160,old+step*10))
  prefs.zoom=n
  const [w,h]=ui.getSize()
  ui.setMinimumSize(Math.ceil(392*n/100),Math.ceil(406*n/100))
  ui.setSize(step?Math.round(w*n/old):432,step?Math.round(h*n/old):664)
  prefs.panel=ui.getBounds()
  position(ui,'panel')
  ui.webContents.setZoomFactor(n/100);call('zoomLevel',n);remember()
}
function expand(on){
  if(!!reader===on)return
  if(on){
    reader=ui.getBounds()
    const a=screen.getDisplayMatching(reader).workArea
    ui.setMinimumSize(Math.min(810,a.width),Math.min(520,a.height))
    ui.setSize(Math.min(1050,a.width),Math.min(790,a.height))
    ui.center();ui.webContents.setZoomFactor(1)
  }else{
    const z=prefs.zoom/100
    ui.setMinimumSize(Math.ceil(392*z),Math.ceil(406*z))
    ui.setBounds(reader);reader=null;ui.webContents.setZoomFactor(z)
  }
  call('readerChanged',on)
}
function handlePet(m){
  if(m.type==='ready'){invoke(pet,'setCompanion',current().id,current().label);invoke(pet,'say',note)}
  if(m.type==='menu')menu()?.popup({window:pet})
  if(m.type==='grab')drag={at:screen.getCursorScreenPoint(),pos:pet.getPosition(),moved:false}
  if(m.type==='move'&&drag){
    const p=screen.getCursorScreenPoint(),x=p.x-drag.at.x,y=p.y-drag.at.y
    if(Math.hypot(x,y)>3)drag.moved=true
    if(drag.moved)pet.setPosition(drag.pos[0]+x,drag.pos[1]+y)
  }
  if(m.type==='drop'&&drag){
    if(!drag.moved)toggle(ui)
    else {prefs.pet=pet.getBounds();position(pet,'pet');remember()}
    drag=null
  }
}
function ready(){
  sync();ai.config();call('zoomLevel',prefs.zoom)
  if(test){
    call('startNavigationTest')
    call('verifyNavigation',true)
    return
  }
  call('restoreStockReports',load(dir,'stock-reports'))
  call('start',load(dir,'state'),false,false,load(dir,'reviews','[]'))
}
function handle(m){
  if(marketKinds.has(m.type)){
    if(test)call('answer',m.token,'')
    else market(m.type,m.ids).then(raw=>call('answer',m.token,raw)).catch(()=>call('answer',m.token,''))
    return
  }
  switch(m.type){
    case 'ready':ready();break
    case 'save':save(dir,'state',m.state);break
    case 'saveArchive':save(dir,'reviews',m.reports);break
    case 'saveStockReports':save(dir,'stock-reports',m.reports);break
    case 'say':note=m.text;invoke(pet,'say',note);break
    case 'monitor':paused=!m.on;menu();break
    case 'companion':choose(m.id);break
    case 'rotation':setPeriod(m.minutes);break
    case 'panelTitle':
      if(typeof m.title==='string'&&[...m.title].length<=6&&!/[\x00-\x1f]/.test(m.title)){
        prefs.title=m.title.trim();persist();sync();call('toast','已保存面板名称')
      }
      break
    case 'pricePermission':call('pricePermission',m.token,test||Notification.isSupported()?'allowed':'denied');break
    case 'priceNotice':
      if(test)break
      if(m.sound)shell.beep()
      if(m.system&&Notification.isSupported()){
        const n=new Notification({title:String(m.title).slice(0,100),body:String(m.text).slice(0,300),icon,silent:true})
        n.on('click',()=>show(ui));n.on('failed',()=>call('toast','请检查系统通知权限'));n.show()
      }
      break
    case 'setAI':case 'deleteAI':if(!test)ai.edit(m);break
    case 'getAI':ai.config();break
    case 'analyze':ai.analyze(m);break
    case 'cancelAI':ai.cancel();break
    case 'keysPage':if(!test)shell.openExternal('https://platform.openai.com/api-keys');break
    case 'zoom':if([-1,0,1].includes(m.step))zoom(m.step);break
    case 'reader':expand(m.expanded);break
    case 'hide':ui.hide();menu();break
    case 'quit':app.quit();break
    case 'testCompanionRotation':if(test)cycle();break
    case 'log':if(test)console.log(m.text);break
    case 'failed':if(test){console.error(m.text);app.exit(1)}break
    case 'passed':if(test){console.log('Desktop smoke passed');app.exit(0)}break
  }
}
function create(panel){
  const w=new BrowserWindow({width:panel?432:226,height:panel?664:216,show:false,frame:false,
    transparent:true,backgroundColor:'#00000000',alwaysOnTop:true,skipTaskbar:!panel,resizable:panel,
    maximizable:panel,hasShadow:panel,icon,title:'小盘友',autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
      sandbox:true,backgroundThrottling:false,partition:panel?'panel':'pet',spellcheck:false}})
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  w.webContents.on('will-navigate',e=>e.preventDefault())
  w.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
  w.on('close',e=>{if(!quitting){e.preventDefault();w.hide();menu()}})
  w.webContents.on('before-input-event',(e,k)=>{
    if(k.type!=='keyDown'||!panel)return
    if(k.control&&['-','=','+','0'].includes(k.key)){e.preventDefault();zoom(k.key==='0'?0:k.key==='-'?-1:1)}
    if(k.control&&k.key==='q')app.quit()
  })
  return w
}
async function run(){
  app.setAppUserModelId('com.wmforever.panpal')
  Menu.setApplicationMenu(null)
  prefs={zoom:100,minutes:0,...JSON.parse(load(dir,'preferences','{}'))}
  if(test)prefs.zoom=80
  ai=aiService(dir,safeStorage,call,test)
  ui=create(true);pet=create(false)
  const z=prefs.zoom/100
  ui.setMinimumSize(Math.ceil(392*z),Math.ceil(406*z))
  position(ui,'panel');position(pet,'pet')
  ui.webContents.setZoomFactor(z)
  if(!test){
    tray=new Tray(path.join(__dirname,'tray.png'));tray.on('click',()=>toggle(ui))
    schedule()
    let pending
    const defer=()=>{clearTimeout(pending);pending=setTimeout(remember,400)}
    ui.on('move',defer);ui.on('resize',defer)
    screen.on('display-removed',()=>{position(ui,'panel');position(pet,'pet')})
  }
  ipcMain.on('panpal',(event,m)=>{
    if(!m||!here(ui)||!here(pet)||event.senderFrame!==event.sender.mainFrame)return
    const isPet=event.sender===pet.webContents
    if(!isPet&&event.sender!==ui.webContents)return
    if(event.senderFrame.url!==pathToFileURL(resource(isPet?'pet.html':'index.html')).href)return
    try{if(isPet)handlePet(m);else handle(m)}
    catch(err){
      if(test){console.error(err.message);app.exit(1);return}
      if(m.type==='ready'){dialog.showErrorBox('小盘友','本地数据读取失败，已停止启动，请检查数据文件。');app.quit()}
      else if(['setAI','deleteAI'].includes(m.type))ai.config('系统密钥存储或配置文件不可用。')
      else call('toast','操作失败，请检查本机存储或系统权限。')
    }
  })
  if(test)setTimeout(()=>{console.error('Desktop test timeout');app.exit(3)},90000)
  await Promise.all([pet.loadFile(resource('pet.html')),ui.loadFile(resource('index.html'))])
  if(!test){pet.showInactive();show(ui);menu();setInterval(()=>call('tick'),1000)}
}
if(!test&&!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',()=>{if(here(ui))show(ui)})
  app.on('before-quit',()=>{quitting=true;remember()})
  app.whenReady().then(run).catch(err=>{if(test)console.error(err.message);else dialog.showErrorBox('小盘友','启动失败，请检查本地配置和存储权限。');app.exit(1)})
}
