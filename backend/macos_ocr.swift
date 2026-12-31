import Foundation
import Vision
import AppKit
import CoreImage
import CoreGraphics

struct CharBox: Codable {
    let ch: String
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let dotsAbove: Int
    let dotsBelow: Int
    let underlines: Int
    let dotted: Bool
    let isBarline: Bool
}

struct OcrBox: Codable {
    let text: String
    let x: Double      // left (0..1)
    let y: Double      // top (0..1, top-down coordinate)
    let w: Double
    let h: Double
    let confidence: Float
    let chars: [CharBox]
}

struct BarlineBox: Codable {
    let x: Double      // center x (0..1)
    let y: Double      // top y (0..1)
    let h: Double      // height (0..1)
    let isDouble: Bool
}

struct OcrOutput: Codable {
    let width: Int
    let height: Int
    let boxes: [OcrBox]
    let barlines: [BarlineBox]
}

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: macos_ocr <image_path>\n", stderr)
    exit(1)
}

let imagePath = CommandLine.arguments[1]
guard let nsImage = NSImage(contentsOfFile: imagePath),
      var rect = Optional(NSRect(origin: .zero, size: nsImage.size)),
      let rawCg = nsImage.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    fputs("Failed to load image: \(imagePath)\n", stderr)
    exit(2)
}

// MARK: - 1. Image Preprocessing (Upscale + Grayscale + Auto-Invert Dark Background + Contrast)
func preprocessImage(_ cg: CGImage) -> (ocrImage: CGImage, grayBuffer: [UInt8], width: Int, height: Int) {
    let ciContext = CIContext(options: [.useSoftwareRenderer: false])
    var ci = CIImage(cgImage: cg)

    let origW = CGFloat(cg.width)
    let targetMinW: CGFloat = 2000.0
    var scale: CGFloat = 1.0
    if origW < targetMinW && origW > 0 {
        scale = min(3.0, targetMinW / origW)
    }
    if scale > 1.05 {
        if let lanczos = CIFilter(name: "CILanczosScaleTransform") {
            lanczos.setValue(ci, forKey: kCIInputImageKey)
            lanczos.setValue(scale, forKey: kCIInputScaleKey)
            lanczos.setValue(1.0, forKey: kCIInputAspectRatioKey)
            if let out = lanczos.outputImage {
                ci = out
            }
        }
    }

    if let colorCtrl = CIFilter(name: "CIColorControls") {
        colorCtrl.setValue(ci, forKey: kCIInputImageKey)
        colorCtrl.setValue(0.0, forKey: kCIInputSaturationKey)
        colorCtrl.setValue(1.22, forKey: kCIInputContrastKey)
        colorCtrl.setValue(0.02, forKey: kCIInputBrightnessKey)
        if let out = colorCtrl.outputImage {
            ci = out
        }
    }
    if let sharpen = CIFilter(name: "CISharpenLuminance") {
        sharpen.setValue(ci, forKey: kCIInputImageKey)
        sharpen.setValue(0.45, forKey: kCIInputSharpnessKey)
        if let out = sharpen.outputImage {
            ci = out
        }
    }

    let extent = ci.extent.integral
    let w = max(1, Int(extent.width))
    let h = max(1, Int(extent.height))

    var gray = [UInt8](repeating: 255, count: w * h)
    let colorSpace = CGColorSpaceCreateDeviceGray()
    if let processedCg = ciContext.createCGImage(ci, from: extent),
       let ctx = CGContext(
           data: &gray,
           width: w,
           height: h,
           bitsPerComponent: 8,
           bytesPerRow: w,
           space: colorSpace,
           bitmapInfo: CGImageAlphaInfo.none.rawValue
       ) {
        ctx.draw(processedCg, in: CGRect(x: 0, y: 0, width: w, height: h))
    }

    // Check average luminance: if dark background (< 115), invert to white background + black ink
    var sum: UInt64 = 0
    let step = max(1, (w * h) / 20000)
    var count: UInt64 = 0
    var idx = 0
    while idx < gray.count {
        sum += UInt64(gray[idx])
        count += 1
        idx += step
    }
    let avgLum = count > 0 ? Double(sum) / Double(count) : 255.0
    if avgLum < 115.0 {
        for i in 0..<gray.count {
            gray[i] = 255 &- gray[i]
        }
    }

    var finalCg = cg
    if let provider = CGDataProvider(data: Data(gray) as CFData),
       let built = CGImage(
           width: w,
           height: h,
           bitsPerComponent: 8,
           bitsPerPixel: 8,
           bytesPerRow: w,
           space: colorSpace,
           bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
           provider: provider,
           decode: nil,
           shouldInterpolate: true,
           intent: .defaultIntent
       ) {
        finalCg = built
    }

    return (finalCg, gray, w, h)
}

// MARK: - 2. Pixel-level Jianpu Mark Detector (Tight Core Bounds, Octave Dots, Underlines, Isolated Dot, Barline)
struct JianpuMarks {
    let dotsAbove: Int
    let dotsBelow: Int
    let underlines: Int
    let dotted: Bool
    let isBarline: Bool
}

func countVerticalDotClusters(
    _ gray: [UInt8], _ w: Int, _ h: Int,
    x0: Int, x1: Int, y0: Int, y1: Int,
    thresh: UInt8, maxDotWidth: Int, maxDotHeight: Int
) -> Int {
    let lx = max(0, x0)
    let rx = min(w - 1, x1)
    let ty = max(0, y0)
    let by = min(h - 1, y1)
    if rx <= lx || by <= ty { return 0 }

    let regionW = rx - lx + 1
    var rowHasDot = [Bool](repeating: false, count: by - ty + 1)

    for y in ty...by {
        var darkCount = 0
        var minDx = rx
        var maxDx = lx
        for x in lx...rx {
            if gray[y * w + x] < thresh {
                darkCount += 1
                if x < minDx { minDx = x }
                if x > maxDx { maxDx = x }
            }
        }
        let span = darkCount > 0 ? (maxDx - minDx + 1) : 0
        if darkCount >= 2 && span <= max(3, min(maxDotWidth, Int(Double(regionW) * 0.55))) {
            rowHasDot[y - ty] = true
        }
    }

    var clusters = 0
    var inRun = false
    var runLen = 0
    for has in rowHasDot {
        if has {
            if !inRun {
                inRun = true
                runLen = 1
            } else {
                runLen += 1
            }
        } else {
            if inRun {
                if runLen >= 2 && runLen <= max(4, maxDotHeight) {
                    clusters += 1
                }
                inRun = false
                runLen = 0
            }
        }
    }
    if inRun && runLen >= 2 && runLen <= max(4, maxDotHeight) {
        clusters += 1
    }
    return min(2, clusters)
}

func detectJianpuMarks(
    _ gray: [UInt8], _ imgW: Int, _ imgH: Int,
    chStr: String,
    nx: Double, ny: Double, nw: Double, nh: Double
) -> JianpuMarks {
    let px = Int(nx * Double(imgW))
    let py = Int(ny * Double(imgH))
    let pw = max(4, Int(nw * Double(imgW)))
    let ph = max(8, Int(nh * Double(imgH)))

    let pad = max(6, ph / 2)
    let sx0 = max(0, px - pad)
    let sx1 = min(imgW - 1, px + pw + pad)
    let sy0 = max(0, py - pad)
    let sy1 = min(imgH - 1, py + ph + pad)
    var minV: UInt8 = 255
    var maxV: UInt8 = 0
    var sy = sy0
    while sy <= sy1 {
        var sx = sx0
        while sx <= sx1 {
            let v = gray[sy * imgW + sx]
            if v < minV { minV = v }
            if v > maxV { maxV = v }
            sx += 2
        }
        sy += 2
    }
    let thresh: UInt8 = (Int(maxV) - Int(minV) > 40)
        ? UInt8(min(210, Int(minV) + Int(Double(Int(maxV) - Int(minV)) * 0.52)))
        : 165

    let bx0 = max(0, px)
    let bx1 = min(imgW - 1, px + pw)
    let by0 = max(0, py)
    let by1 = min(imgH - 1, py + ph)

    var runs: [(start: Int, end: Int, maxSpan: Int, avgFill: Double)] = []
    var inRun = false
    var rStart = by0
    var rMaxSpan = 0
    var rFillSum = 0.0
    var rRows = 0

    if bx1 > bx0 && by1 > by0 {
        for y in by0...by1 {
            var dark = 0
            var minDx = bx1
            var maxDx = bx0
            for x in bx0...bx1 {
                if gray[y * imgW + x] < thresh {
                    dark += 1
                    if x < minDx { minDx = x }
                    if x > maxDx { maxDx = x }
                }
            }
            if dark >= 1 {
                let span = maxDx - minDx + 1
                let fill = Double(dark) / Double(max(1, bx1 - bx0 + 1))
                if !inRun {
                    inRun = true
                    rStart = y
                    rMaxSpan = span
                    rFillSum = fill
                    rRows = 1
                } else {
                    if span > rMaxSpan { rMaxSpan = span }
                    rFillSum += fill
                    rRows += 1
                }
            } else if inRun {
                runs.append((rStart, y - 1, rMaxSpan, rFillSum / Double(max(1, rRows))))
                inRun = false
            }
        }
        if inRun {
            runs.append((rStart, by1, rMaxSpan, rFillSum / Double(max(1, rRows))))
        }
    }

    var coreTop = by0
    var coreBottom = by1
    if let bestRun = runs.max(by: { ($0.end - $0.start) < ($1.end - $1.start) }) {
        if (bestRun.end - bestRun.start) >= 4 {
            coreTop = bestRun.start
            coreBottom = bestRun.end
        }
    }
    let coreH = max(6, coreBottom - coreTop + 1)

    var isBarline = false
    if chStr == "1" {
        var widths: [Int] = []
        for y in coreTop...coreBottom {
            var minDx = bx1
            var maxDx = bx0
            var dark = 0
            for x in bx0...bx1 {
                if gray[y * imgW + x] < thresh {
                    dark += 1
                    if x < minDx { minDx = x }
                    if x > maxDx { maxDx = x }
                }
            }
            if dark > 0 {
                widths.append(maxDx - minDx + 1)
            }
        }
        if widths.count >= max(8, Int(Double(coreH) * 0.85)) {
            let maxW = widths.max() ?? pw
            let sortedW = widths.sorted()
            let medW = sortedW[sortedW.count / 2]
            if Double(maxW) <= Double(coreH) * 0.24 && Double(medW) <= Double(coreH) * 0.16 && (maxW - medW) <= 2 {
                isBarline = true
            }
        }
    }

    let ulX0 = max(0, px - Int(Double(pw) * 0.15))
    let ulX1 = min(imgW - 1, px + pw + Int(Double(pw) * 0.15))
    let ulW = max(1, ulX1 - ulX0 + 1)
    let ulY0 = min(imgH - 1, coreBottom + max(1, Int(Double(coreH) * 0.05)))
    let ulY1 = min(imgH - 1, coreBottom + Int(Double(coreH) * 0.65))

    var underlines = 0
    var lastUnderlineY = ulY0
    if ulY1 > ulY0 {
        var inLine = false
        var lineThickness = 0
        for ry in ulY0...ulY1 {
            var dark = 0
            for rx in ulX0...ulX1 {
                if gray[ry * imgW + rx] < thresh { dark += 1 }
            }
            if Double(dark) / Double(ulW) >= 0.65 {
                if !inLine {
                    inLine = true
                    lineThickness = 1
                } else {
                    lineThickness += 1
                }
                lastUnderlineY = ry
            } else {
                if inLine {
                    if lineThickness <= max(5, Int(Double(coreH) * 0.24)) {
                        underlines += 1
                    }
                    inLine = false
                    lineThickness = 0
                }
            }
        }
        if inLine && lineThickness <= max(5, Int(Double(coreH) * 0.24)) {
            underlines += 1
        }
    }
    underlines = min(2, underlines)

    let dotX0 = px + Int(Double(pw) * 0.08)
    let dotX1 = px + Int(Double(pw) * 0.92)
    let aboveY0 = max(0, coreTop - Int(Double(coreH) * 0.68))
    let aboveY1 = max(0, coreTop - max(2, Int(Double(coreH) * 0.08)))
    let maxDotW = max(4, Int(Double(coreH) * 0.30))
    let maxDotH = max(4, Int(Double(coreH) * 0.28))
    let dotsAbove = countVerticalDotClusters(
        gray, imgW, imgH,
        x0: dotX0, x1: dotX1, y0: aboveY0, y1: aboveY1,
        thresh: thresh, maxDotWidth: maxDotW, maxDotHeight: maxDotH
    )

    let belowStartY = underlines > 0
        ? (lastUnderlineY + max(2, Int(Double(coreH) * 0.08)))
        : (coreBottom + max(2, Int(Double(coreH) * 0.08)))
    let belowEndY = min(imgH - 1, belowStartY + Int(Double(coreH) * 0.62))
    let dotsBelow = countVerticalDotClusters(
        gray, imgW, imgH,
        x0: dotX0, x1: dotX1, y0: belowStartY, y1: belowEndY,
        thresh: thresh, maxDotWidth: maxDotW, maxDotHeight: maxDotH
    )

    var dotted = false
    let rdX0 = min(imgW - 1, px + pw + max(2, Int(Double(coreH) * 0.06)))
    let rdX1 = min(imgW - 1, px + pw + max(6, Int(Double(coreH) * 0.42)))
    let rdY0 = coreTop + Int(Double(coreH) * 0.35)
    let rdY1 = coreBottom
    if rdX1 > rdX0 + 2 && rdY1 > rdY0 + 2 {
        var minDx = rdX1, maxDx = rdX0, minDy = rdY1, maxDy = rdY0
        var darkPixels = 0
        for y in rdY0...rdY1 {
            for x in rdX0...rdX1 {
                if gray[y * imgW + x] < thresh {
                    darkPixels += 1
                    if x < minDx { minDx = x }
                    if x > maxDx { maxDx = x }
                    if y < minDy { minDy = y }
                    if y > maxDy { maxDy = y }
                }
            }
        }
        if darkPixels >= 3 {
            let blobW = maxDx - minDx + 1
            let blobH = maxDy - minDy + 1
            let maxAllowed = max(4, Int(Double(coreH) * 0.28))
            var rightEdgeDark = 0
            for y in rdY0...rdY1 {
                if gray[y * imgW + rdX1] < thresh { rightEdgeDark += 1 }
            }
            if blobW <= maxAllowed && blobH <= maxAllowed && rightEdgeDark == 0 {
                dotted = true
            }
        }
    }

    return JianpuMarks(
        dotsAbove: dotsAbove,
        dotsBelow: dotsBelow,
        underlines: underlines,
        dotted: dotted,
        isBarline: isBarline
    )
}

// MARK: - 3. Vision OCR Helper
func runVisionOnCGImage(
    _ targetCg: CGImage,
    fullGray: [UInt8],
    fullW: Int,
    fullH: Int,
    cropYOffsetPx: Int,
    cropHeightPx: Int,
    minTextHeight: Float
) -> [OcrBox] {
    var out: [OcrBox] = []
    let request = VNRecognizeTextRequest { req, err in
        if let err = err {
            fputs("Vision OCR error: \(err)\n", stderr)
            return
        }
        guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
        for obs in observations {
            guard let candidate = obs.topCandidates(1).first else { continue }
            let box = obs.boundingBox
            let localTopY = 1.0 - Double(box.origin.y + box.size.height)
            let localH = Double(box.size.height)

            let fullTopY = (Double(cropYOffsetPx) + localTopY * Double(cropHeightPx)) / Double(fullH)
            let fullBoxH = (localH * Double(cropHeightPx)) / Double(fullH)
            let text = candidate.string

            var charBoxes: [CharBox] = []
            var curIdx = text.startIndex
            while curIdx < text.endIndex {
                let nextIdx = text.index(after: curIdx)
                let chStr = String(text[curIdx..<nextIdx])
                if !chStr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    if let rectObs = try? candidate.boundingBox(for: curIdx..<nextIdx) {
                        let cb = rectObs.boundingBox
                        let cx = Double(cb.origin.x)
                        let localCy = 1.0 - Double(cb.origin.y + cb.size.height)
                        let cw = Double(cb.size.width)
                        let localCh = Double(cb.size.height)

                        let cy = (Double(cropYOffsetPx) + localCy * Double(cropHeightPx)) / Double(fullH)
                        let ch = (localCh * Double(cropHeightPx)) / Double(fullH)

                        var dAbove = 0
                        var dBelow = 0
                        var uLines = 0
                        var isDot = false
                        var isBar = false
                        if chStr.count == 1, let c = chStr.first, ("0"..."7").contains(c) {
                            let marks = detectJianpuMarks(
                                fullGray, fullW, fullH,
                                chStr: chStr, nx: cx, ny: cy, nw: cw, nh: ch
                            )
                            dAbove = marks.dotsAbove
                            dBelow = marks.dotsBelow
                            uLines = marks.underlines
                            isDot = marks.dotted
                            isBar = marks.isBarline
                        }
                        charBoxes.append(CharBox(
                            ch: chStr,
                            x: cx,
                            y: cy,
                            w: cw,
                            h: ch,
                            dotsAbove: dAbove,
                            dotsBelow: dBelow,
                            underlines: uLines,
                            dotted: isDot,
                            isBarline: isBar
                        ))
                    }
                }
                curIdx = nextIdx
            }

            out.append(OcrBox(
                text: text,
                x: Double(box.origin.x),
                y: fullTopY,
                w: Double(box.size.width),
                h: fullBoxH,
                confidence: candidate.confidence,
                chars: charBoxes
            ))
        }
    }

    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hant", "zh-Hans", "en-US"]
    request.usesLanguageCorrection = false
    request.minimumTextHeight = minTextHeight

    let handler = VNImageRequestHandler(cgImage: targetCg, options: [:])
    try? handler.perform([request])
    return out
}

// MARK: - 4. Missing Horizontal Band Recovery
func recoverMissedBands(
    _ fullCg: CGImage,
    gray: [UInt8],
    w: Int,
    h: Int,
    existing: [OcrBox]
) -> [OcrBox] {
    var rowInk = [Double](repeating: 0.0, count: h)
    for y in 0..<h {
        var dark = 0
        var total = 0
        var x = Int(Double(w) * 0.04)
        let xEnd = Int(Double(w) * 0.96)
        while x < xEnd {
            if gray[y * w + x] < 160 { dark += 1 }
            total += 1
            x += 2
        }
        rowInk[y] = total > 0 ? Double(dark) / Double(total) : 0.0
    }

    var bands: [(y0: Int, y1: Int)] = []
    var inBand = false
    var bStart = 0
    let minBandH = max(14, Int(Double(h) * 0.010))
    let maxBandH = Int(Double(h) * 0.12)
    var gap = 0
    let maxGap = max(4, Int(Double(h) * 0.005))

    for y in 0..<h {
        let active = rowInk[y] >= 0.012 && rowInk[y] <= 0.45
        if active {
            if !inBand {
                inBand = true
                bStart = y
            }
            gap = 0
        } else if inBand {
            gap += 1
            if gap > maxGap {
                let bEnd = y - gap
                if (bEnd - bStart) >= minBandH && (bEnd - bStart) <= maxBandH {
                    bands.append((bStart, bEnd))
                }
                inBand = false
                gap = 0
            }
        }
    }
    if inBand {
        let bEnd = h - 1
        if (bEnd - bStart) >= minBandH && (bEnd - bStart) <= maxBandH {
            bands.append((bStart, bEnd))
        }
    }

    var recovered: [OcrBox] = []
    for band in bands {
        let ny0 = Double(band.y0) / Double(h)
        let ny1 = Double(band.y1) / Double(h)
        var coveredWidth = 0.0
        for b in existing {
            let bMid = b.y + b.h * 0.5
            if bMid >= ny0 - 0.008 && bMid <= ny1 + 0.008 {
                coveredWidth += b.w
            }
        }
        if coveredWidth < 0.15 {
            let padY = max(18, Int(Double(band.y1 - band.y0) * 0.45))
            let cy0 = max(0, band.y0 - padY)
            let cy1 = min(h, band.y1 + padY)
            let ch = cy1 - cy0
            if ch >= 20, let cropped = fullCg.cropping(to: CGRect(x: 0, y: cy0, width: w, height: ch)) {
                let extra = runVisionOnCGImage(
                    cropped,
                    fullGray: gray,
                    fullW: w,
                    fullH: h,
                    cropYOffsetPx: cy0,
                    cropHeightPx: ch,
                    minTextHeight: 0.04
                )
                for nb in extra {
                    let nbMid = nb.y + nb.h * 0.5
                    if nbMid >= ny0 - 0.012 && nbMid <= ny1 + 0.012 {
                        recovered.append(nb)
                    }
                }
            }
        }
    }
    return recovered
}

// MARK: - 4.5 Pixel-level Vertical Barline Detector (| and ||)
func detectVerticalBarlines(_ gray: [UInt8], w: Int, h: Int) -> [BarlineBox] {
    let minLen = max(24, Int(Double(h) * 0.015))
    let maxLen = max(60, Int(Double(h) * 0.060))
    let thresh: UInt8 = 165

    // Step 1: Collect tall vertical dark runs per column
    struct ColRun {
        let x: Int
        let y0: Int
        let y1: Int
    }
    var colRuns: [ColRun] = []
    let xStart = max(8, Int(Double(w) * 0.015))
    let xEnd = min(w - 8, Int(Double(w) * 0.992))

    for x in xStart..<xEnd {
        var inRun = false
        var y0 = 0
        var gap = 0
        for y in 0..<h {
            if gray[y * w + x] < thresh {
                if !inRun {
                    inRun = true
                    y0 = y
                }
                gap = 0
            } else if inRun {
                gap += 1
                if gap > 2 {
                    let y1 = y - gap
                    let len = y1 - y0 + 1
                    if len >= minLen && len <= maxLen {
                        colRuns.append(ColRun(x: x, y0: y0, y1: y1))
                    }
                    inRun = false
                    gap = 0
                }
            }
        }
        if inRun {
            let y1 = h - 1
            let len = y1 - y0 + 1
            if len >= minLen && len <= maxLen {
                colRuns.append(ColRun(x: x, y0: y0, y1: y1))
            }
        }
    }

    // Step 2: Merge adjacent columns (dx <= 2) with overlapping y ranges into single vertical strokes
    struct Stroke {
        var x0: Int
        var x1: Int
        var y0: Int
        var y1: Int
        var colCount: Int
    }
    var strokes: [Stroke] = []
    for r in colRuns {
        var merged = false
        for i in stride(from: strokes.count - 1, through: max(0, strokes.count - 25), by: -1) {
            let s = strokes[i]
            if r.x - s.x1 <= 2 && r.x >= s.x0 {
                let ovTop = max(s.y0, r.y0)
                let ovBot = min(s.y1, r.y1)
                if ovBot - ovTop >= minLen / 2 {
                    strokes[i].x1 = max(s.x1, r.x)
                    strokes[i].y0 = min(s.y0, r.y0)
                    strokes[i].y1 = max(s.y1, r.y1)
                    strokes[i].colCount += 1
                    merged = true
                    break
                }
            }
        }
        if !merged {
            strokes.append(Stroke(x0: r.x, x1: r.x, y0: r.y0, y1: r.y1, colCount: 1))
        }
    }

    // Step 3: Filter for true thin straight barlines (aspect >= 4.8, narrow uniform width, no wide serifs/arms)
    var validBars: [(cx: Int, y0: Int, y1: Int)] = []
    for s in strokes {
        let sw = s.x1 - s.x0 + 1
        let sh = s.y1 - s.y0 + 1
        if sw > max(9, Int(Double(sh) * 0.22)) { continue }
        if Double(sh) / Double(max(1, sw)) < 4.8 { continue }

        // Verify horizontal neighborhood doesn't have wide digit body/serifs attached
        let checkLeft = max(0, s.x0 - max(4, sw + 2))
        let checkRight = min(w - 1, s.x1 + max(4, sw + 2))
        var sideDarkRows = 0
        for y in (s.y0 + 3)..<(s.y1 - 3) {
            if gray[y * w + checkLeft] < thresh || gray[y * w + checkRight] < thresh {
                sideDarkRows += 1
            }
        }
        let bodyRows = max(1, (s.y1 - s.y0) - 6)
        // Allow double-bar neighbor on one side, so check that not BOTH sides are busy
        var leftBusy = 0
        var rightBusy = 0
        for y in (s.y0 + 3)..<(s.y1 - 3) {
            if gray[y * w + checkLeft] < thresh { leftBusy += 1 }
            if gray[y * w + checkRight] < thresh { rightBusy += 1 }
        }
        if Double(leftBusy) / Double(bodyRows) > 0.35 && Double(rightBusy) / Double(bodyRows) > 0.35 {
            continue
        }
        if Double(sideDarkRows) / Double(bodyRows) > 0.72 {
            // Could be a double barline or repeat bar — only allow if one side is completely clean
            if !(Double(leftBusy) / Double(bodyRows) < 0.12 || Double(rightBusy) / Double(bodyRows) < 0.12) {
                continue
            }
        }

        validBars.append(((s.x0 + s.x1) / 2, s.y0, s.y1))
    }

    // Step 4: Merge double barlines (||) within 18px on the same vertical band
    validBars.sort { a, b in
        if abs(a.y0 - b.y0) > minLen { return a.y0 < b.y0 }
        return a.cx < b.cx
    }
    var out: [BarlineBox] = []
    var used = [Bool](repeating: false, count: validBars.count)
    for i in 0..<validBars.count {
        if used[i] { continue }
        used[i] = true
        var cx = Double(validBars[i].cx)
        var y0 = validBars[i].y0
        var y1 = validBars[i].y1
        var isDouble = false

        for j in (i + 1)..<validBars.count {
            if used[j] { continue }
            let dx = abs(validBars[j].cx - validBars[i].cx)
            let ov = min(y1, validBars[j].y1) - max(y0, validBars[j].y0)
            if dx <= max(18, Int(Double(w) * 0.012)) && ov >= minLen / 2 {
                used[j] = true
                cx = (cx + Double(validBars[j].cx)) * 0.5
                y0 = min(y0, validBars[j].y0)
                y1 = max(y1, validBars[j].y1)
                isDouble = true
                break
            }
        }
        out.append(BarlineBox(
            x: cx / Double(w),
            y: Double(y0) / Double(h),
            h: Double(y1 - y0 + 1) / Double(h),
            isDouble: isDouble
        ))
    }
    return out
}

// MARK: - 5. Execute Full-Page + Missed-Band Recovery OCR + Barline Detection
let pre = preprocessImage(rawCg)
var allBoxes = runVisionOnCGImage(
    pre.ocrImage,
    fullGray: pre.grayBuffer,
    fullW: pre.width,
    fullH: pre.height,
    cropYOffsetPx: 0,
    cropHeightPx: pre.height,
    minTextHeight: 0.006
)

let missedBoxes = recoverMissedBands(pre.ocrImage, gray: pre.grayBuffer, w: pre.width, h: pre.height, existing: allBoxes)
allBoxes.append(contentsOf: missedBoxes)

let barlines = detectVerticalBarlines(pre.grayBuffer, w: pre.width, h: pre.height)

let output = OcrOutput(width: pre.width, height: pre.height, boxes: allBoxes, barlines: barlines)
let encoder = JSONEncoder()
if let data = try? encoder.encode(output),
   let jsonStr = String(data: data, encoding: .utf8) {
    print(jsonStr)
} else {
    fputs("Failed to encode OCR JSON\n", stderr)
    exit(3)
}
