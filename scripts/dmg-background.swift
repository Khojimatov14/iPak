// Run on macOS: swift scripts/dmg-background.swift src-tauri/assets/dmg-background.png
import AppKit

let width = 720, height = 440
let image = NSImage(size: NSSize(width: width, height: height))
image.lockFocus()
NSColor(calibratedRed: 0.96, green: 0.95, blue: 0.98, alpha: 1).setFill()
NSBezierPath(rect: NSRect(x: 0, y: 0, width: width, height: height)).fill()
let gradient = NSGradient(starting: NSColor(calibratedRed: 0.98, green: 0.97, blue: 0.99, alpha: 1), ending: NSColor(calibratedRed: 0.93, green: 0.91, blue: 0.97, alpha: 1))!
gradient.draw(in: NSBezierPath(rect: NSRect(x: 0, y: 0, width: width, height: height)), angle: -25)
func text(_ value: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ color: NSColor, _ weight: NSFont.Weight = .regular) {
    (value as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color])
}
let ink = NSColor(calibratedRed: 0.16, green: 0.13, blue: 0.23, alpha: 1)
let muted = NSColor(calibratedRed: 0.43, green: 0.39, blue: 0.49, alpha: 1)
let accent = NSColor(calibratedRed: 0.46, green: 0.32, blue: 0.68, alpha: 1)
text("iPak", 44, 366, 30, ink, .semibold)
text("Your workspace starts here.", 44, 326, 20, ink, .medium)
text("Drag iPak into Applications to install.", 45, 300, 13, muted)
// All layout coordinates below share one horizontal centerline, 240px from top.
// Keep the original 144×144px squares. A 156px icon canvas includes the
// icons' transparent inset, so their visible artwork fills each square.
let centerY: CGFloat = 200 // AppKit origin is bottom-left: 440 - 240.
for x in [CGFloat(190), CGFloat(530)] {
    let rect = NSRect(x: x - 72, y: centerY - 72, width: 144, height: 144)
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow(); shadow.shadowColor = NSColor.black.withAlphaComponent(0.045)
    shadow.shadowBlurRadius = 12; shadow.shadowOffset = NSSize(width: 0, height: -4); shadow.set()
    NSColor.white.withAlphaComponent(0.85).setFill()
    let shape = NSBezierPath(roundedRect: rect, xRadius: 20, yRadius: 20)
    shape.fill()
    NSGraphicsContext.restoreGraphicsState()
    NSColor(calibratedRed: 0.84, green: 0.81, blue: 0.89, alpha: 1).setStroke()
    shape.lineWidth = 1; shape.stroke()
}
let arrow = NSBezierPath()
arrow.move(to: NSPoint(x: 324, y: centerY)); arrow.line(to: NSPoint(x: 396, y: centerY))
arrow.move(to: NSPoint(x: 385, y: centerY + 10)); arrow.line(to: NSPoint(x: 396, y: centerY)); arrow.line(to: NSPoint(x: 385, y: centerY - 10))
accent.setStroke(); arrow.lineWidth = 2; arrow.lineCapStyle = .round; arrow.lineJoinStyle = .round; arrow.stroke()
NSColor(calibratedRed: 0.81, green: 0.78, blue: 0.87, alpha: 0.7).setFill()
NSBezierPath(rect: NSRect(x: 44, y: 82, width: 632, height: 1)).fill()
text("After copying, open iPak from Applications.", 45, 52, 12, muted, .medium)
text("Free & open source", 45, 24, 10, muted)
text("github.com/Khojimatov14/iPak", 510, 24, 10, muted)
// Optional alignment proof: icons are drawn only into a separate preview output.
// The shipping background always leaves these regions completely empty.
if CommandLine.arguments.contains("--preview") {
    if let icon = NSImage(contentsOfFile: "src-tauri/icons/128x128.png") {
        icon.draw(in: NSRect(x: 112, y: centerY - 78, width: 156, height: 156))
    }
    if let folder = NSImage(contentsOfFile: "/System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/ApplicationsFolderIcon.icns") {
        folder.draw(in: NSRect(x: 452, y: centerY - 78, width: 156, height: 156))
    }
    for (value, x) in [("iPak", CGFloat(190)), ("Applications", CGFloat(530))] {
        let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 13), .foregroundColor: ink]
        let size = (value as NSString).size(withAttributes: attrs)
        (value as NSString).draw(at: NSPoint(x: x - size.width / 2, y: centerY - 108), withAttributes: attrs)
    }
}
image.unlockFocus()
let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
