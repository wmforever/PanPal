import AppKit
let image=NSImage(contentsOfFile:"Resources/pet.svg")!
let folder=CommandLine.arguments[1]
for n in [16,32,128,256,512] {
    for scale in 1...2 {
        let size=CGFloat(n*scale)
        let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:Int(size),pixelsHigh:Int(size),bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:bitmap)
        NSColor(calibratedRed:0.105,green:0.13,blue:0.18,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:size*0.06,y:size*0.06,width:size*0.88,height:size*0.88),xRadius:size*0.20,yRadius:size*0.20).fill()
        image.draw(in:NSRect(x:0,y:size*0.12,width:size,height:size*0.77))
        NSGraphicsContext.restoreGraphicsState()
        let suffix=scale==1 ? "" : "@2x"
        try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:folder+"/icon_\(n)x\(n)\(suffix).png"))
    }
}
