import AppKit
import WebKit

struct Companion {
    let id:String, label:String, symbol:String, detail:String
    init(_ id:String,_ label:String,_ symbol:String,_ detail:String){
        self.id=id;self.label=label;self.symbol=symbol;self.detail=detail
    }
    static let all=[
        Companion("pet","黑猫","cat.fill","戴着薄荷耳机，敲敲键盘"),
        Companion("shiba","柴犬","dog.fill","摇摇尾巴，陪你看盘"),
        Companion("panda","熊猫","pawprint.fill","捧一杯热茶，慢慢看"),
        Companion("bunny","垂耳兔","hare.fill","耳朵轻摆，悄悄记笔记"),
        Companion("fox","小狐狸","pawprint.fill","举起放大镜，找找新线索")
    ]
    static let periods=[0,5,15,30,60]
}

extension App {
    var appName:String { Bundle.main.object(forInfoDictionaryKey:"CFBundleName") as? String ?? "小盘友" }
    var brand:String {panelTitle.isEmpty ? appName:panelTitle}
    func setPanelTitle(_ value:String){
        let title=value.trimmingCharacters(in:.whitespacesAndNewlines)
        guard title.count<=6,title.rangeOfCharacter(from:.controlCharacters)==nil else{return}
        panelTitle=title
        if !smoke {UserDefaults.standard.set(title,forKey:"companion.title")}
        reader?.title=brand+"  ·  个股分析"
        syncCompanions()
        update()
        call("toast",["已保存面板名称"])
    }
    func restoreCompanion(){
        if !smoke {
            let prefs=UserDefaults.standard
            panelTitle=prefs.string(forKey:"companion.title") ?? ""
            let id=prefs.string(forKey:"companion.id")
            companion=Companion.all.first{$0.id==id} ?? Companion.all[0]
            let minutes=prefs.integer(forKey:"companion.minutes")
            rotationMinutes=Companion.periods.contains(minutes) ? minutes:0
        }
        resetRotation()
    }
    func resetRotation(){nextRotation=Date().addingTimeInterval(TimeInterval(60*rotationMinutes))}
    func rotateIfNeeded(at now:Date){
        guard rotationMinutes>0,now>=nextRotation,
              let i=Companion.all.firstIndex(where:{$0.id==companion.id}) else{return}
        selectCompanion(Companion.all[(i+1)%Companion.all.count].id)
    }
    func selectCompanion(_ id:String){
        guard let next=Companion.all.first(where:{$0.id==id}) else{return}
        companion=next
        if !smoke {UserDefaults.standard.set(id,forKey:"companion.id")}
        resetRotation()
        call("setCompanion",[next.id,next.label],to:pet)
        syncCompanions()
        update()
    }
    func setRotation(_ minutes:Int){
        guard Companion.periods.contains(minutes) else{return}
        rotationMinutes=minutes
        if !smoke {UserDefaults.standard.set(minutes,forKey:"companion.minutes")}
        resetRotation()
        syncCompanions()
        update()
    }
    func syncCompanions(){
        let options=Companion.all.map{["id":$0.id,"label":$0.label,"detail":$0.detail]}
        call("syncCompanions",[options,companion.id,rotationMinutes,Companion.periods,brand])
    }
    @objc func chooseCompanion(_ item:NSMenuItem){
        if let id=item.representedObject as? String {selectCompanion(id)}
    }
    @objc func chooseRotation(_ item:NSMenuItem){setRotation(item.tag)}
    func companionMenu()->NSMenu {
        let menu=NSMenu()
        for p in Companion.all {
            let item=menu.addItem(withTitle:p.label,action:#selector(chooseCompanion(_:)),keyEquivalent:"")
            item.representedObject=p.id;item.target=self
            item.state=p.id==companion.id ? .on:.off
            if let image=NSImage(contentsOf:root.appendingPathComponent(p.id+".svg")){
                image.size=NSSize(width:30,height:23);item.image=image
            }
        }
        menu.addItem(.separator())
        let periods=NSMenu()
        for t in Companion.periods {
            let label=t==0 ? "手动切换":"每 "+String(t)+" 分钟"
            let item=periods.addItem(withTitle:label,action:#selector(chooseRotation(_:)),keyEquivalent:"")
            item.tag=t;item.target=self;item.state=t==rotationMinutes ? .on:.off
        }
        menu.addItem(withTitle:"自动轮换",action:nil,keyEquivalent:"").submenu=periods
        return menu
    }
}
