// Run on macOS: swift scripts/dmg-background.swift src-tauri/assets/dmg-background.png
import AppKit

let width = 720, height = 440
let image = NSImage(size: NSSize(width: width, height: height))
image.lockFocus()
NSColor(calibratedRed: 0.96, green: 0.95, blue: 0.98, alpha: 1).setFill()
NSBezierPath(rect: NSRect(x: 0, y: 0, width: width, height: height)).fill()
let gradient = NSGradient(starting: NSColor(calibratedRed: 0.88, green: 0.83, blue: 0.98, alpha: 0.7), ending: .clear)!
gradient.draw(in: NSBezierPath(ovalIn: NSRect(x: 260, y: 170, width: 600, height: 450)), angle: 145)
func text(_ value: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ color: NSColor, _ weight: NSFont.Weight = .regular) {
    (value as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color])
}
let ink = NSColor(calibratedRed: 0.16, green: 0.13, blue: 0.23, alpha: 1)
let muted = NSColor(calibratedRed: 0.43, green: 0.39, blue: 0.49, alpha: 1)
let accent = NSColor(calibratedRed: 0.46, green: 0.32, blue: 0.68, alpha: 1)
text("iPak", 44, 366, 30, ink, .semibold)
text("YOUR TOOLS. IN PERFECT ORDER.", 45, 341, 10, accent, .medium)
text("Your workspace starts here.", 44, 316, 20, ink, .medium)
text("Drag iPak into Applications to install.", 45, 291, 13, muted)
// Finder places the real app and Applications icons at these two centers.
for x in [CGFloat(190), CGFloat(530)] {
    let rect = NSRect(x: x - 73, y: 120, width: 146, height: 135)
    NSColor.white.withAlphaComponent(0.48).setFill()
    let shape = NSBezierPath(roundedRect: rect, xRadius: 25, yRadius: 25)
    shape.fill()
    NSColor(calibratedRed: 0.78, green: 0.74, blue: 0.85, alpha: 0.65).setStroke()
    shape.lineWidth = 1; shape.stroke()
}
let arrow = NSBezierPath()
arrow.move(to: NSPoint(x: 320, y: 215)); arrow.line(to: NSPoint(x: 397, y: 215))
arrow.move(to: NSPoint(x: 385, y: 226)); arrow.line(to: NSPoint(x: 397, y: 215)); arrow.line(to: NSPoint(x: 385, y: 204))
accent.setStroke(); arrow.lineWidth = 2; arrow.lineCapStyle = .round; arrow.lineJoinStyle = .round; arrow.stroke()
NSColor(calibratedRed: 0.81, green: 0.78, blue: 0.87, alpha: 0.7).setFill()
NSBezierPath(rect: NSRect(x: 44, y: 82, width: 632, height: 1)).fill()
text("01  Drag to Applications", 45, 52, 12, muted, .medium)
text("02  Open iPak from Applications", 360, 52, 12, muted, .medium)
text("Free & open source", 45, 24, 10, muted)
text("github.com/Khojimatov14/iPak", 510, 24, 10, muted)
image.unlockFocus()
let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
