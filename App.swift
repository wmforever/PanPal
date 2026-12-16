import AppKit
import WebKit
import UserNotifications

final class Surface: NSPanel {
    var isPet = false
    var clicked: (() -> Void)?
    var context: (() -> Void)?
    var moved: (() -> Void)?
    var origin: NSPoint?
    var anchor = NSPoint.zero
    var dragged = false
    var zoomPercent=100
    var zoomAction: ((Int)->Void)?
    var sizing: NSRect?
    var scale:CGFloat {CGFloat(zoomPercent)/100}
    func resizeFromCorner(_ start:NSRect,dx:CGFloat,dy:CGFloat) {
        let v=(screen ?? NSScreen.main!).visibleFrame
        let w=max(minSize.width,min(v.maxX-start.minX,start.width+dx))
        let h=max(minSize.height,min(start.maxY-v.minY,start.height-dy))
        setFrame(NSRect(x:start.minX,y:start.maxY-h,width:w,height:h),display:true)
    }
    override var canBecomeKey: Bool { !isPet }
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if !isPet && event.modifierFlags.intersection([.command,.control,.option]) == .command {
            switch event.keyCode {
            case 24,69:zoomAction?(1);return true
            case 27,78:zoomAction?(-1);return true
            case 29,82:zoomAction?(0);return true
            default:break
            }
        }
        if !isPet && event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command,
           let key = event.charactersIgnoringModifiers {
            if let selector = ["a":"selectAll:", "v":"paste:", "x":"cut:", "c":"copy:", "z":"undo:"][key] {
                return NSApp.sendAction(NSSelectorFromString(selector), to:nil, from:self)
            }
            if key == "w" { clicked?(); return true }
            if key == "q" { NSApp.terminate(nil);return true }
        }
        return super.performKeyEquivalent(with:event)
    }
    override func sendEvent(_ e: NSEvent) {
        if e.type == .rightMouseDown && isPet {context?(); return}
        if let start=sizing {
            if e.type == .leftMouseDragged {
                let pt=NSEvent.mouseLocation
                resizeFromCorner(start,dx:pt.x-anchor.x,dy:pt.y-anchor.y)
                return
            }
            if e.type == .leftMouseUp {sizing=nil;clamp();moved?();return}
        }
        let p=e.locationInWindow
        if !isPet && e.type == .leftMouseDown && p.x>frame.width-26*scale && p.y<26*scale {
            sizing=frame;anchor=NSEvent.mouseLocation;return
        }
        if e.type == .leftMouseDown && (isPet || (p.y > frame.height-52*scale && p.y < frame.height-5 && p.x < frame.width-220*scale && p.x>5)) {
            origin = frame.origin; anchor = NSEvent.mouseLocation; dragged = false
            return
        }
        if let start = origin {
            if e.type == .leftMouseDragged {
                let pt = NSEvent.mouseLocation, dx = pt.x-anchor.x, dy = pt.y-anchor.y
                if hypot(dx,dy) > 3 { dragged = true; setFrameOrigin(NSPoint(x:start.x+dx,y:start.y+dy)) }
                return
            }
            if e.type == .leftMouseUp {
                origin = nil
                if dragged {clamp(); moved?()} else if isPet {clicked?()}
                return
            }
        }
        super.sendEvent(e)
    }
    func clamp(){
        let v = (screen ?? NSScreen.main!).visibleFrame
        let w=min(frame.width,v.width),h=min(frame.height,v.height)
        let dest=NSRect(x:max(v.minX,min(frame.minX,v.maxX-w)),y:max(v.minY,min(frame.minY,v.maxY-h)),width:w,height:h)
        if frame != dest {setFrame(dest,display:true)}
    }
}
final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    let root = Bundle.main.resourceURL!
    let file = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("MiaoPan/state.json")
    var reader:NSWindow?
    private var stockFile:URL {file.deletingLastPathComponent().appendingPathComponent("stock-reports.json")}
    var archiveFile: URL {file.deletingLastPathComponent().appendingPathComponent("reviews.json")}
    let navigationTest = CommandLine.arguments.contains("--navigation-smoke")
    var smoke: Bool {navigationTest || CommandLine.arguments.contains("--smoke")}
    private var reviewOnce = CommandLine.arguments.contains("--review-once")
    private var reportReview = false
    private func reviewStatus(_ text:String){
        if reportReview { NSLog("Review: %@",text) }
    }
    let status = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
    var cat: Surface!, panel: Surface!, ui: WKWebView!, pet: WKWebView!
    private var provider=Provider("openai")!
    private var aiTask:URLSessionDataTask?
    private var aiID=0
    private var model=StockAI.defaultModel
    var panelTitle=""
    var companion=Companion.all[0]
    var rotationMinutes=0
    var nextRotation=Date.distantFuture
    var paused = false
    var timer: Timer?
    var note = ""
    var net = URLSession(configuration:.ephemeral)
    func make(_ isPet:Bool) -> (Surface,WKWebView) {
        let area=NSScreen.main!.visibleFrame
        let h = isPet ? 216 : min(664,area.height-10)
        let w:CGFloat = isPet ? 226 : 432
        let rect = NSRect(x:area.maxX-w-(isPet ? 12:250),y:area.minY+(isPet ? 6:16),width:w,height:h)
        let win = Surface(contentRect:rect, styleMask: isPet ? [.borderless,.nonactivatingPanel] : [.borderless,.nonactivatingPanel,.resizable],backing:.buffered,defer:false)
        win.appearance=NSAppearance(named:.darkAqua)
        win.isPet=isPet;win.hidesOnDeactivate=false;win.isFloatingPanel=true
        win.hasShadow = !isPet;win.isOpaque=false;win.backgroundColor = .clear
        win.level = .floating;win.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
        win.isReleasedWhenClosed=false
        let c=WKWebViewConfiguration()
        c.userContentController.add(self,name:"app")
        c.websiteDataStore = .nonPersistent()
        let view=WKWebView(frame:NSRect(origin:.zero,size:rect.size),configuration:c)
        view.setValue(false,forKey:"drawsBackground")
        view.underPageBackgroundColor = .clear
        view.autoresizingMask=[.width,.height]
        win.contentView=view
        let k=isPet ? "cat":"panel"
        if !smoke, let raw=UserDefaults.standard.string(forKey:k) {win.setFrameOrigin(NSPointFromString(raw))}
        if !isPet {
            let saved=smoke ? 100:UserDefaults.standard.integer(forKey:"panelZoom")
            win.zoomPercent=(70...160).contains(saved) ? saved:100
            win.minSize=NSSize(width:ceil(392*win.scale),height:ceil(406*win.scale))
            if !smoke,let raw=UserDefaults.standard.string(forKey:"panelSize"){
                let size=NSSizeFromString(raw)
                if size.width>=win.minSize.width && size.height>=win.minSize.height {win.setContentSize(size)}
            }
            win.zoomAction={ [weak self] step in self?.zoom(step) }
            win.delegate=self
        }
        win.clamp()
        if !smoke {
            win.moved = { [weak win] in
                guard let win else{return}
                let prefs=UserDefaults.standard
                prefs.set(NSStringFromPoint(win.frame.origin),forKey:k)
                if !isPet {
                    prefs.set(NSStringFromSize(win.frame.size),forKey:"panelSize")
                    prefs.set(win.zoomPercent,forKey:"panelZoom")
                }
            }
        }
        view.loadFileURL(root.appendingPathComponent(isPet ? "pet.html":"index.html"),allowingReadAccessTo:root)
        return (win,view)
    }
    // Keep one WebKit session for quotes, conversation state and pending requests.
    private func setReader(_ expanded:Bool){
        if expanded {
            guard reader==nil else{return}
            let area=(panel.screen ?? NSScreen.main!).visibleFrame
            let size=NSSize(width:min(1050,area.width-20),height:min(790,area.height-52))
            let w=NSWindow(contentRect:NSRect(origin:.zero,size:size),
                styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            w.isReleasedWhenClosed=false
            w.appearance=NSAppearance(named:.darkAqua)
            w.title=brand+"  ·  个股分析"
            w.minSize=NSSize(width:min(810,size.width),height:min(520,size.height))
            w.setFrameOrigin(NSPoint(x:area.midX-w.frame.width/2,y:area.midY-w.frame.height/2))
            w.delegate=self
            reader=w
            panel.orderOut(nil)
            panel.contentView=NSView(frame:ui.frame)
            w.contentView=ui
            ui.frame=NSRect(origin:.zero,size:size)
            ui.pageZoom=1
            if !smoke {NSApp.activate(ignoringOtherApps:true);w.makeKeyAndOrderFront(nil);w.makeFirstResponder(ui)}
        } else {
            guard let w=reader else{return}
            w.orderOut(nil);w.delegate=nil
            w.contentView=nil
            panel.contentView=ui
            ui.frame=NSRect(origin:.zero,size:panel.frame.size)
            ui.pageZoom=panel.scale
            reader=nil
            if !smoke {show()}
        }
        call("readerChanged",[expanded])
        update()
    }
    func windowShouldClose(_ sender:NSWindow)->Bool {
        if sender === reader {setReader(false);return false}
        return true
    }
    func windowDidEndLiveResize(_ notification:Notification){
        guard let win=notification.object as? Surface else{return}
        win.clamp();win.moved?()
    }
    func applicationDidChangeScreenParameters(_ notification:Notification){
        panel?.clamp();cat?.clamp()
    }
    func zoom(_ step:Int){
        let previous=panel.frame, old=panel.scale
        let target=step==0 ? 100:max(70,min(160,panel.zoomPercent+step*10))
        let area=(panel.screen ?? NSScreen.main!).visibleFrame
        panel.zoomPercent=target
        let scale=panel.scale
        panel.minSize=NSSize(width:ceil(392*scale),height:ceil(406*scale))
        let width=min(area.width,max(panel.minSize.width,step==0 ? 432:(previous.width*scale/old).rounded()))
        let height=min(area.height,max(panel.minSize.height,step==0 ? 664:(previous.height*scale/old).rounded()))
        let x=max(area.minX,min(previous.midX-width/2,area.maxX-width))
        let y=max(area.minY,min(previous.midY-height/2,area.maxY-height))
        panel.setFrame(NSRect(x:x.rounded(),y:y.rounded(),width:width,height:height),display:true)
        ui.pageZoom=scale
        call("zoomLevel",[target])
        panel.moved?()
    }
    func applicationDidFinishLaunching(_ notification:Notification){
        if !smoke, let id=Bundle.main.bundleIdentifier, let first=NSRunningApplication.runningApplications(withBundleIdentifier:id).first(where:{$0.processIdentifier != ProcessInfo.processInfo.processIdentifier}){
            first.activate(options:[]);NSApp.terminate(nil);return
        }
        if !smoke {UNUserNotificationCenter.current().delegate=self}
        restoreCompanion()
        (cat,pet)=make(true);(panel,ui)=make(false)
        cat.clicked={self.toggle()};panel.clicked={self.toggle()}
        cat.context={self.menu().popUp(positioning:nil,at:NSEvent.mouseLocation,in:nil)}
        update()
        if !smoke {cat.orderFrontRegardless(); show()}
        timer=Timer.scheduledTimer(withTimeInterval:1,repeats:true){[weak self] _ in self?.call("tick"); self?.rotateIfNeeded(at:Date())}
        if smoke {DispatchQueue.main.asyncAfter(deadline:.now()+80){exit(2)}}
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{show();return true}
    @objc func show(){
        if let w=reader {w.makeKeyAndOrderFront(nil);return}
        panel.clamp();panel.makeKeyAndOrderFront(nil);panel.orderFrontRegardless();panel.makeFirstResponder(ui)}
    @objc func toggle(){if let w=reader {if w.isVisible && !w.isMiniaturized {w.orderOut(nil)} else {w.deminiaturize(nil);show()};update();return};if panel.isVisible {panel.orderOut(nil)} else {show()};update()}
    @objc func hidePet(){if cat.isVisible {cat.orderOut(nil)} else {cat.clamp();cat.orderFrontRegardless()};update()}
    @objc func pause(){call("toggleMonitor")}
    @objc func quit(){NSApp.terminate(nil)}
    @objc func reset(){
        let v=NSScreen.main!.visibleFrame
        cat.setFrameOrigin(NSPoint(x:v.maxX-238,y:v.minY+6));panel.setFrameOrigin(NSPoint(x:v.maxX-682,y:v.minY+12))
        cat.clamp();cat.moved?();panel.moved?();cat.orderFrontRegardless();show();update()
    }
    func menu()->NSMenu {
        let m=NSMenu()
        func add(_ label:String,_ action:Selector,_ key:String=""){m.addItem(withTitle:label,action:action,keyEquivalent:key).target=self}
        m.addItem(withTitle:brand+"  •  "+(paused ? "已暂停":"监控已开启"),action:nil,keyEquivalent:"")
        add((reader?.isVisible ?? panel.isVisible) ? "收起面板":"打开面板",#selector(toggle))
        m.addItem(withTitle:"切换宠物 · "+companion.label,action:nil,keyEquivalent:"").submenu=companionMenu()
        add(cat.isVisible ? "隐藏宠物":"显示宠物",#selector(hidePet))
        add(paused ? "开启监控":"暂停监控",#selector(pause))
        add("重置位置",#selector(reset))
        m.addItem(.separator());add("退出"+brand,#selector(quit),"q")
        return m
    }
    func update(){
        let title=brand+" · "+companion.label
        status.button?.image=NSImage(systemSymbolName:companion.symbol,accessibilityDescription:title) ?? NSImage(systemSymbolName:"pawprint.fill",accessibilityDescription:title)
        status.button?.toolTip=title+" · 自选股提醒"
        status.menu=menu()
    }
    func call(_ name:String,_ args:[Any]=[],to:WKWebView?=nil){
        guard let data=try? JSONSerialization.data(withJSONObject:args),let s=String(data:data,encoding:.utf8) else{return}
        (to ?? ui)?.evaluateJavaScript("window."+name+"?.(..."+s+"); void 0"){_,error in
            if let error {NSLog("JS %@",String(describing:error))}
        }
    }
    func request(_ token:Int,_ kind:String,_ codes:[String]){
        let url: String
        if kind=="notices" {
            guard codes.count==3,codes[0].range(of:"^[0-9]{6}$",options:.regularExpression) != nil,
                  codes.dropFirst().allSatisfy({$0.range(of:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$",options:.regularExpression) != nil}) else{call("answer",[token,""]);return}
            url="https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=8&page_index=1&ann_type=A&stock_list="+codes[0]+"&begin_time="+codes[1]+"&end_time="+codes[2]
        } else if kind=="limitPool" || kind=="brokenPool" {
            guard let date=codes.first,date.range(of:"^20[0-9]{6}$",options:.regularExpression) != nil else{call("answer",[token,""]);return}
            let path=kind=="limitPool" ? "getTopicZTPool":"getTopicZBPool"
            url="https://push2ex.eastmoney.com/"+path+"?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=1000&sort=fbt:asc&date="+date
        } else if kind=="search" {
            guard let term=codes.first, !term.isEmpty,term.count<=30,
                  let encoded=term.addingPercentEncoding(withAllowedCharacters:CharacterSet.alphanumerics) else{call("answer",[token,""]);return}
            url="https://smartbox.gtimg.cn/s3/?v=2&q="+encoded+"&t=all"
        } else {
            guard !codes.isEmpty,codes.count<=42,codes.allSatisfy({$0.range(of:"^(sh|sz|bj)[0-9]{6}$",options:.regularExpression) != nil})else{call("answer",[token,""]);return}
            switch kind {
            case "rawDaily":url="https://ifzq.gtimg.cn/appstock/app/fqkline/get?param="+codes[0]+",day,,,180,"
            case "dailyBackup":url="https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol="+codes[0]+"&scale=240&ma=no&datalen=180"
            case "quote":url="https://qt.gtimg.cn/q="+codes.joined(separator:",")
            case "week","month":
                url="https://ifzq.gtimg.cn/appstock/app/fqkline/get?param="+codes[0]+","+kind+",,,180,qfq"
            case "m1","m5","m15","m30","m60","m120":
                url="https://ifzq.gtimg.cn/appstock/app/kline/mkline?param="+codes[0]+","+kind+",,180"
            case "minutes":url="https://web.ifzq.gtimg.cn/appstock/app/day/query?code="+codes[0]
            default:url="https://ifzq.gtimg.cn/appstock/app/fqkline/get?param="+codes[0]+",day,,,180,qfq"
            }
        }
        let alternative:String?
        if ["history","rawDaily","week","month"].contains(kind) {
            alternative=url.replacingOccurrences(of:"https://ifzq.",with:"https://web.ifzq.")
        } else if kind=="minutes" {
            alternative=url.replacingOccurrences(of:"https://web.ifzq.",with:"https://ifzq.")
        } else {alternative=nil}
        fetchMarket(token,kind,url,alternative)
    }
    private func fetchMarket(_ token:Int,_ kind:String,_ url:String,_ alternative:String?){
        let req=URLRequest(url:URL(string:url)!,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:8)
        net.dataTask(with:req){data,response,_ in
            var value=""
            if let d=data,d.count<1000000,(response as? HTTPURLResponse)?.statusCode==200 {
                let enc=String.Encoding(rawValue:CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
                value=String(data:d,encoding:kind=="quote" ? enc:.utf8) ?? String(data:d,encoding:enc) ?? ""
            }
            if let backup=alternative, !value.hasPrefix("{") {
                self.fetchMarket(token,kind,backup,nil)
                return
            }
            let result=value
            DispatchQueue.main.async { self.call("answer",[token,result]) }
        }.resume()
    }
    private func catalog()->[String:[String:Any]]{
        var items=[String:[String:Any]]()
        for id in ["openai","deepseek","qwen","ollama","custom"] {
            let saved=smoke ? nil:UserDefaults.standard.dictionary(forKey:"ai.profile."+id)
            let address=saved?["address"] as? String ?? ""
            let preferred=saved?["model"] as? String ?? ((id=="openai" && !smoke) ? UserDefaults.standard.string(forKey:"aiModel") ?? "" : "")
            let candidate=Provider(id,address)
            let ready = !smoke && (candidate?.local==true ? !preferred.isEmpty : candidate?.vault.contains()==true)
            items[id]=["ready":ready,"model":preferred,"address":address]
        }
        return items
    }
    func aiConfig(_ error:String=""){
        call("configured",[provider.id,catalog(),error])
    }
    func aiAction(_ action:String,_ m:[String:Any]){
        if action=="getAI" {aiConfig();return}
        if action=="cancelAI" {aiID=0;aiTask?.cancel();aiTask=nil;return}
        if action=="setAI" || action=="deleteAI" {
            guard !smoke else{return}
            guard aiTask==nil else{aiConfig("请先等待分析完成。");return}
            let address=(m["address"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
            guard let id=m["provider"] as? String,let target=Provider(id,address) else{
                aiConfig("请检查工作空间 ID 或完整 HTTPS 接口地址。");return
            }
            if action=="deleteAI" {
                guard !target.local,target.vault.remove() else{aiConfig("无法清除密钥，请检查钥匙串。");return}
                aiConfig();return
            }
            let key=(m["key"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
            let name=(m["model"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
            guard StockAI.validModel(name) else{aiConfig("请填写正确的模型 ID。");return}
            if !target.local {
                if !key.isEmpty {
                    guard (id != "openai" || key.hasPrefix("sk-")),key.count<1024,key.utf8.allSatisfy({ $0>32 && $0<127 }) else{aiConfig("请核对密钥格式。");return}
                    guard target.vault.write(key) else{aiConfig("钥匙串写入失败，请检查授权。");return}
                } else if !target.vault.contains(){aiConfig("请先填写此接口的 API Key。");return}
            }
            model=name;provider=target
            UserDefaults.standard.set(["model":name,"address":address],forKey:"ai.profile."+id)
            UserDefaults.standard.set(id,forKey:"ai.active")
            aiConfig();return
        }
        guard action=="analyze",let id=m["token"] as? Int,let input=m["input"] as? String else{return}
        let board=m["scope"] as? String=="review"
        func reject(_ error:String){if board {reviewStatus(error)};call("aiResult",[id,false,error])}
        guard m["provider"] as? String==provider.id else{reject("服务商已变更，请重新打开分析窗口。");return}
        guard input.utf8.count<24000, aiTask==nil else{reject("请稍后再试。");return}
        if smoke {
            let sample=#"{"status":"completed","output":[{"type":"message","content":[{"type":"output_text","text":"测试回包 <b>仅文本</b>"}]}]}"#
            let (ok,text)=StockAI.parse(200,Data(sample.utf8));call("aiResult",[id,ok,text]);return
        }
        if board {reviewStatus("Reading configured credential")}
        guard let key=provider.local ? "" : provider.vault.read() else{reject("无法读取密钥，请检查钥匙串或重新配置。");return}
        guard let req=try? StockAI.request(key:key,model:model,input:input,provider:provider,board:board,research:m["scope"] as? String=="research") else{reject("分析请求生成失败。");return}
        if board {reviewStatus("Submitting request")}
        aiID=id
        let chat=provider.chat
        aiTask=StockAI.session.dataTask(with:req){[weak self] data,response,_ in
            let (ok,text)=StockAI.parse((response as? HTTPURLResponse)?.statusCode ?? 0,data,chat:chat)
            DispatchQueue.main.async { [weak self] in
                guard let self,self.aiID==id else{return}
                self.aiID=0;self.aiTask=nil
                if board {
                    self.reviewStatus(ok ? "Completed, characters: "+String(text.count):text)
                    self.reportReview=false
                }
                self.call("aiResult",[id,ok,text])
            }
        }
        aiTask?.resume()
    }
    func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,
                                withCompletionHandler completionHandler:@escaping (UNNotificationPresentationOptions)->Void){
        completionHandler([.banner,.list])
    }
    private func checkAlertPermission(_ token:Int,request:Bool){
        if smoke {call("pricePermission",[token,"allowed"]);return}
        let center=UNUserNotificationCenter.current()
        func respond(_ result:String){
            DispatchQueue.main.async { self.call("pricePermission",[token,result]) }
        }
        center.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .authorized,.provisional: respond("allowed")
            case .notDetermined:
                if request {
                    center.requestAuthorization(options:[.alert]) { granted,error in
                        respond(error != nil ? "error" : granted ? "allowed":"denied")
                    }
                } else {respond("unknown")}
            default: respond("denied")
            }
        }
    }
    private func priceNotice(_ m:[String:Any]){
        guard !smoke else{return}
        if m["sound"] as? Bool==true {NSSound.beep()}
        guard m["system"] as? Bool==true,let title=m["title"] as? String,let text=m["text"] as? String else{return}
        let content=UNMutableNotificationContent()
        content.title=String(title.prefix(100))
        content.body=String(text.prefix(300))
        let request=UNNotificationRequest(identifier:UUID().uuidString,content:content,trigger:nil)
        UNUserNotificationCenter.current().add(request){ error in
            if error != nil {
                DispatchQueue.main.async {self.call("toast",["系统通知未送达，请检查通知权限"])}
            }
        }
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive msg:WKScriptMessage){
        guard msg.frameInfo.isMainFrame,msg.frameInfo.request.url?.isFileURL == true, let m=msg.body as? [String:Any],let action=m["type"] as? String else{return}
        if msg.webView === pet {if action=="ready"{call("setCompanion",[companion.id,companion.label],to:pet);call("say",[note],to:pet)};return}
        guard msg.webView === ui else{return}
        switch action {
        case "getAI","setAI","deleteAI","analyze","cancelAI":aiAction(action,m)
        case "reader":
            if let expanded=m["expanded"] as? Bool {setReader(expanded)}
        case "saveStockReports":
            if !smoke,let raw=m["reports"] as? String {
                do {
                    try FileManager.default.createDirectory(at:stockFile.deletingLastPathComponent(),withIntermediateDirectories:true)
                    try raw.write(to:stockFile,atomically:true,encoding:.utf8)
                } catch {call("stockWriteError")}
            }
        case "keysPage":if !smoke {NSWorkspace.shared.open(URL(string:"https://platform.openai.com/api-keys")!)}
        case "zoom":
            if let step=m["step"] as? Int,(-1...1).contains(step){zoom(step)}
        case "testCompanionRotation":
            if navigationTest {
                guard rotationMinutes==5,companion.id==Companion.all.last?.id else{exit(6)}
                rotateIfNeeded(at:nextRotation.addingTimeInterval(-1))
                guard companion.id==Companion.all.last?.id else{exit(6)}
                rotateIfNeeded(at:nextRotation)
                guard companion.id==Companion.all.first?.id else{exit(6)}
            }
        case "panelTitle":
            if let value=m["title"] as? String {setPanelTitle(value)}
        case "companion":
            if let id=m["id"] as? String { selectCompanion(id) }
        case "rotation":
            if let minutes=m["minutes"] as? Int { setRotation(minutes) }
        case "ready":
            syncCompanions()
            ui.pageZoom=panel.scale
            call("zoomLevel",[panel.zoomPercent])
            if !smoke {
                let active=UserDefaults.standard.string(forKey:"ai.active") ?? "openai"
                if let item=catalog()[active],let saved=Provider(active,item["address"] as? String ?? "") {
                    provider=saved
                    if let value=item["model"] as? String,!value.isEmpty {model=value}
                }
            }
            aiConfig()
            let data=smoke ? nil:try? String(contentsOf:file,encoding:.utf8)
            let launch = reviewOnce && !smoke && provider.id=="openai"
            reviewOnce=false;reportReview=launch
            let archived = !smoke && FileManager.default.fileExists(atPath:archiveFile.path)
                ? ((try? String(contentsOf:archiveFile,encoding:.utf8)) ?? "invalid") : "[]"
            let stockReports = !smoke && FileManager.default.fileExists(atPath:stockFile.path)
                ? ((try? String(contentsOf:stockFile,encoding:.utf8)) ?? "invalid") : "[]"
            call("restoreStockReports",[stockReports])
            if navigationTest {
                call("startNavigationTest")
                zoom(-1);zoom(-1)
                DispatchQueue.main.asyncAfter(deadline:.now()+0.35){self.call("verifyNavigation",[true])}
            } else {
                call("start",[data ?? "",smoke,launch,archived])
                if !smoke && CommandLine.arguments.contains("--companions") {call("openCompanions")}
            }
        case "saveArchive":
            if !smoke,let raw=m["reports"] as? String {
                do {
                    try FileManager.default.createDirectory(at:archiveFile.deletingLastPathComponent(),withIntermediateDirectories:true)
                    try raw.write(to:archiveFile,atomically:true,encoding:.utf8)
                } catch {call("archiveError")}
            }
        case "save":
            if !smoke,let raw=m["state"] as? String {
                do{try FileManager.default.createDirectory(at:file.deletingLastPathComponent(),withIntermediateDirectories:true)
                    try raw.write(to:file,atomically:true,encoding:.utf8)}
                catch {call("toast",["无法保存设置，请检查目录权限"])}
            }
        case "quote","history","rawDaily","dailyBackup","search","notices","minutes","limitPool","brokenPool","week","month","m1","m5","m15","m30","m60","m120":
            if let token=m["token"] as? Int,let ids=m["ids"] as? [String]{
                if navigationTest {call("answer",[token,""])}
                else {request(token,action,ids)}
            }
        case "pricePermission":
            if let token=m["token"] as? Int {checkAlertPermission(token,request:m["request"] as? Bool==true)}
        case "priceNotice":priceNotice(m)
        case "monitor": paused = !(m["on"] as? Bool ?? true);update()
        case "say": note=m["text"] as? String ?? "";call("say",[note],to:pet)
        case "hide":panel.orderOut(nil);update()
        case "quit":quit()
        case "failed": if smoke{NSLog("Test failed %@",m["text"] as? String ?? "");exit(4)}
        case "log":NSLog("%@",m["text"] as? String ?? "")
        case "passed": if smoke {
            let initial=panel.frame
            panel.resizeFromCorner(initial,dx:80,dy:65)
            guard panel.frame.width==initial.width+80,panel.frame.height==initial.height-65,
                  panel.frame.maxY==initial.maxY,cat.frame.width==226 else{exit(5)}
            NSLog("UI and resize tests passed");exit(0)
        }
        case "done": if smoke { capture(0) }
        case "navigationPassed": if smoke {
            zoom(0)
            DispatchQueue.main.asyncAfter(deadline:.now()+0.25){self.call("verifyUI")}
        }
        default:break
        }
    }
    func capture(_ i:Int){
        let names=["home","detail","rules","editor","pet","analysis","settings","search","board","review","five","daily","date-menu","minute-menu","model-menu","ai-review","global-settings","holdings","radar","archive","holdings-80","study","debate","paper","technical","performance","diagnosis","schedule","daytrend","tfees","reader","stock-history","stock-report","quick-price","trade-sell","trade-history","trade-positions","companions"]
        if i==20{zoom(-1);zoom(-1)}
        let extras=Companion.all.dropFirst().map{$0.id}
        if i==names.count+extras.count{
            selectCompanion(Companion.all[0].id)
            call("dismiss")
            call("verifyNavigation")
            return
        }
        let isPet=i==4 || i>=names.count
        let label=i<names.count ? names[i]:"pet-"+extras[i-names.count]
        if i>=names.count {selectCompanion(extras[i-names.count])}
        if !isPet{call("preview",[i])}
        DispatchQueue.main.asyncAfter(deadline:.now()+0.45) {
            let v:WKWebView = isPet ? self.pet:self.ui
            v.takeSnapshot(with:nil){image,error in
                guard let tiff=image?.tiffRepresentation,let png=NSBitmapImageRep(data:tiff)?.representation(using:.png,properties:[:]) else{exit(3)}
                try? png.write(to:URL(fileURLWithPath:NSTemporaryDirectory()+"miaopan-"+label+".png"))
                self.capture(i+1)
            }
        }
    }
}
let app=NSApplication.shared
let delegate=App()
app.setActivationPolicy(.accessory)
app.delegate=delegate
app.run()
