import Foundation
@main struct Tests {
    static func main() throws {
        let vault=Vault(service:"local.dingpan.miaopan.test."+UUID().uuidString)
        defer { _=vault.remove() }
        precondition(!vault.contains())
        precondition(vault.write("temporary-fake-only"))
        precondition(vault.contains() && vault.read()=="temporary-fake-only")
        precondition(vault.write("temporary-fake-updated") && vault.read()=="temporary-fake-updated")
        precondition(vault.remove() && !vault.contains())
        print("Temporary keychain item passed")
        let req=try StockAI.request(key:"fake-only",model:StockAI.defaultModel,input:"test-input")
        let body=try JSONSerialization.jsonObject(with:req.httpBody!) as! [String:Any]
        precondition(body["store"] as? Bool == false && body["input"] as? String=="test-input")
        precondition(!String(data:req.httpBody!,encoding:.utf8)!.contains("fake-only"))
        precondition(req.url!.absoluteString=="https://api.openai.com/v1/responses")
        precondition(req.value(forHTTPHeaderField:"Authorization")=="Bearer fake-only")
        precondition(!StockAI.validModel("sk-not-a-model") && StockAI.validModel(StockAI.defaultModel))
        let sample=#"{"status":"completed","output":[{"type":"reasoning"},{"type":"message","content":[{"type":"output_text","text":"示例一"},{"type":"output_text","text":"示例二"}]}]}"#
        precondition(StockAI.parse(200,Data(sample.utf8)).1=="示例一\n示例二")
        for n in [0,200,301,400,401,403,404,429,500] {precondition(!StockAI.parse(n,nil).0)}
        precondition(!StockAI.parse(200,Data(#"{"status":"incomplete"}"#.utf8)).0)
        let ds=Provider("deepseek")!,qwen=Provider("qwen","workspace-123")!,local=Provider("ollama")!
        let custom=Provider("custom","https://example.org/api/v1/chat/completions")!
        precondition(Provider("custom","http://example.org/chat/completions")==nil)
        precondition(Provider("custom","https://example.org/chat/completions?key=foo")==nil)
        precondition(Provider("qwen","foo.bar")==nil)
        precondition(qwen.url.host=="workspace-123.cn-beijing.maas.aliyuncs.com")
        precondition(Set([ds,qwen,local,custom,Provider("openai")!,Provider("qwen","workspace-2")!].map{$0.vault.service}).count==6)
        for provider in [ds,qwen,local,custom] {
            let r=try StockAI.request(key:"dummy",model:"model",input:"data",provider:provider)
            let json=try JSONSerialization.jsonObject(with:r.httpBody!) as! [String:Any]
            precondition(r.url==provider.url && (r.value(forHTTPHeaderField:"Authorization")==nil)==provider.local)
            precondition((json["messages"] as? [[String:String]])?.last?["content"]=="data" && json["input"]==nil)
        }
        for provider in [Provider("openai")!,ds,qwen,local,custom] {
            let request=try StockAI.request(key:"fake-only",model:"test",input:"snapshot",provider:provider,board:true)
            let json=try JSONSerialization.jsonObject(with:request.httpBody!) as! [String:Any]
            let instruction=provider.chat ? (json["messages"] as? [[String:String]])?.first?["content"] : json["instructions"] as? String
            precondition(instruction==StockAI.boardInstructions && instruction != StockAI.instructions)
        }
        for provider in [Provider("openai")!,ds,qwen,local,custom] {
            let request=try StockAI.request(key:"fake-only",model:"test",input:"snapshot",provider:provider,research:true)
            let json=try JSONSerialization.jsonObject(with:request.httpBody!) as! [String:Any]
            let instruction=provider.chat ? (json["messages"] as? [[String:String]])?.first?["content"] : json["instructions"] as? String
            precondition(instruction==StockAI.researchInstructions)
        }
        let reply=#"{"choices":[{"finish_reason":"stop","message":{"content":"示例"}}]}"#
        precondition(StockAI.parse(200,Data(reply.utf8),chat:true).1=="示例")
        precondition(!StockAI.parse(200,Data(sample.utf8),chat:true).0)
        print("Five API profiles, isolated keychain names, request construction and mock response handling passed")
    }
}
