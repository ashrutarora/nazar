// Draws the example clips and the test clips. Run: swift tools/make_videos.swift
// Every test frame carries its own number as black and white squares, so a test can read which frame a browser shows.
import AVFoundation
import CoreGraphics

func movie(_ path: String, _ type: AVFileType, _ w: Int, _ h: Int, _ times: [CMTime], _ end: CMTime, bitrate: Int, _ draw: (CGContext, Int) -> Void) {
  let url = URL(fileURLWithPath: path); try? FileManager.default.removeItem(at: url)
  let writer = try! AVAssetWriter(outputURL: url, fileType: type)
  writer.shouldOptimizeForNetworkUse = true
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: bitrate, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoAllowFrameReorderingKey: true, AVVideoMaxKeyFrameIntervalKey: 30]])
  input.mediaTimeScale = 60000
  let pool = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
  writer.add(input); writer.startWriting(); writer.startSession(atSourceTime: .zero)
  for (i, t) in times.enumerated() {
    while !input.isReadyForMoreMediaData { usleep(1000) }
    var b: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, pool.pixelBufferPool!, &b); CVPixelBufferLockBaseAddress(b!, [])
    let c = CGContext(data: CVPixelBufferGetBaseAddress(b!), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(b!), space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    c.translateBy(x: 0, y: CGFloat(h)); c.scaleBy(x: 1, y: -1)
    draw(c, i); CVPixelBufferUnlockBaseAddress(b!, []); pool.append(b!, withPresentationTime: t)
  }
  input.markAsFinished(); writer.endSession(atSourceTime: end)
  let s = DispatchSemaphore(value: 0); writer.finishWriting { s.signal() }; s.wait()
  print(path, writer.status == .completed ? "ok" : "\(writer.error!)")
}
func rgb(_ x: Int, _ a: CGFloat = 1) -> CGColor { CGColor(srgbRed: CGFloat(x >> 16 & 255) / 255, green: CGFloat(x >> 8 & 255) / 255, blue: CGFloat(x & 255) / 255, alpha: a) }
func steps(_ n: Int, _ num: Int64, _ den: Int32) -> [CMTime] { (0..<n).map { CMTime(value: Int64($0) * num, timescale: den) } }

// A squat seen from the side. The bar stays over the middle of the foot, so the lean follows from the depth.
func squat(_ path: String, shin: Double, thigh: Double, wait: Double, down: Double, hold: Double, up: Double, shirt: Int) {
  let W = 720, H = 900, fps = 60.0, total = wait + down + hold + up + 0.7
  let n = Int(total * fps)
  movie(path, .mp4, W, H, steps(n, 1, 60), CMTime(value: Int64(n), timescale: 60), bitrate: 700_000) { c, i in
    let t = Double(i) / fps
    var d = 0.0
    if t > wait && t < wait + down { d = (t - wait) / down } else if t >= wait + down && t <= wait + down + hold { d = 1 } else if t > wait + down + hold { d = max(0, 1 - (t - wait - down - hold) / up) }
    d = d * d * (3 - 2 * d)
    c.setFillColor(rgb(0xd9dcd6)); c.fill(CGRect(x: 0, y: 0, width: W, height: H))
    c.setFillColor(rgb(0xc9cdc5)); for k in 0..<5 { c.fill(CGRect(x: 40 + k * 140, y: 120, width: 4, height: 620)) }
    c.setFillColor(rgb(0x4a5250)); c.fill(CGRect(x: 0, y: 740, width: W, height: 160))
    c.setFillColor(rgb(0x7d3f2c)); c.fill(CGRect(x: 90, y: 740, width: 540, height: 26))
    let S = 540.0, rad = Double.pi / 180, a = (4 + (shin - 4) * d) * rad, b = (3 + (thigh - 3) * d) * rad
    let ankle = CGPoint(x: 330, y: 712), mid = 330 + 0.07 * S
    let knee = CGPoint(x: ankle.x + 0.43 * S * sin(a), y: ankle.y - 0.43 * S * cos(a))
    let hip = CGPoint(x: knee.x - 0.42 * S * sin(b), y: knee.y - 0.42 * S * cos(b))
    let lean = asin(min(0.95, max(-0.95, (mid - hip.x) / (0.46 * S))))
    let neck = CGPoint(x: hip.x + 0.46 * S * sin(lean), y: hip.y - 0.46 * S * cos(lean))
    let head = CGPoint(x: neck.x + 0.17 * S * sin(lean * 0.55) + 6, y: neck.y - 0.17 * S * cos(lean * 0.55))
    let elbow = CGPoint(x: neck.x - 14 + 0.05 * S * sin(lean), y: neck.y + 0.19 * S)
    func limb(_ p: CGPoint, _ q: CGPoint, _ w: Double, _ col: Int) { c.setLineCap(.round); c.setLineWidth(w); c.setStrokeColor(rgb(col)); c.move(to: p); c.addLine(to: q); c.strokePath() }
    func dot(_ p: CGPoint, _ r: Double, _ col: Int, _ al: CGFloat = 1) { c.setFillColor(rgb(col, al)); c.fillEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)) }
    limb(CGPoint(x: ankle.x - 14, y: 728), CGPoint(x: ankle.x + 84, y: 728), 24, 0xf4f1ea)
    limb(ankle, knee, 44, 0x9a6244); limb(knee, hip, 66, 0x23303d); limb(hip, neck, 84, shirt)
    dot(head, 42, 0x9a6244); c.setFillColor(rgb(0x1f1a18)); c.addArc(center: head, radius: 43, startAngle: -.pi * 1.02, endAngle: -.pi * 0.08, clockwise: false); c.fillPath()
    let bar = CGPoint(x: neck.x - 8, y: neck.y - 2)
    dot(bar, 92, 0x20262b); dot(bar, 74, 0x2f3840); dot(bar, 26, 0xb8bfc2); dot(bar, 9, 0x20262b)
    limb(neck, elbow, 32, 0x9a6244); limb(elbow, CGPoint(x: bar.x + 24, y: bar.y + 16), 28, 0x9a6244)
    for p in [ankle, knee, hip] { dot(p, 11, 0xffffff); dot(p, 6, 0xd23c1e) }
  }
}
func numbered(_ path: String, _ type: AVFileType, _ times: [CMTime], _ end: CMTime) {
  movie(path, type, 320, 180, times, end, bitrate: 500_000) { c, i in
    c.setFillColor(rgb(0x808080)); c.fill(CGRect(x: 0, y: 0, width: 320, height: 180))
    for k in 0..<10 { c.setFillColor(rgb((i >> k & 1) == 1 ? 0xffffff : 0)); c.fill(CGRect(x: k * 32, y: 40, width: 32, height: 100)) }
  }
}
squat("example/first-try.mp4", shin: 19, thigh: 58, wait: 0.5, down: 0.75, hold: 0.1, up: 0.8, shirt: 0xc7502f)
squat("example/better.mp4", shin: 31, thigh: 92, wait: 0.95, down: 1.1, hold: 0.2, up: 1.0, shirt: 0x2f6fa8)
let F = "test/fixtures/"
numbered(F + "ntsc.mp4", .mp4, steps(90, 1001, 30000), CMTime(value: 90 * 1001, timescale: 30000))
numbered(F + "slow240.mov", .mov, steps(240, 1, 240), CMTime(value: 240, timescale: 240))
var v: [CMTime] = [], x: Int64 = 0
for i in 0..<100 { v.append(CMTime(value: x, timescale: 600)); x += i % 7 == 0 ? 40 : i % 3 == 0 ? 10 : 20 }
numbered(F + "uneven.mp4", .mp4, v, CMTime(value: x, timescale: 600))
