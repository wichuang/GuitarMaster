import Foundation
import Vision
import AppKit

struct OcrBox: Codable {
    let text: String
    let x: Double      // left (0..1)
    let y: Double      // top (0..1, top-down coordinate)
    let w: Double
    let h: Double
    let confidence: Float
}

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: macos_ocr <image_path>\n", stderr)
    exit(1)
}

let imagePath = CommandLine.arguments[1]
guard let nsImage = NSImage(contentsOfFile: imagePath),
      var rect = Optional(NSRect(origin: .zero, size: nsImage.size)),
      let cgImage = nsImage.cgImage(forProposedRect: &rect, context: nil, hints: nil) else {
    fputs("Failed to load image: \(imagePath)\n", stderr)
    exit(2)
}

var results: [OcrBox] = []
let request = VNRecognizeTextRequest { req, err in
    if let err = err {
        fputs("Vision OCR error: \(err)\n", stderr)
        return
    }
    guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
    for obs in observations {
        guard let candidate = obs.topCandidates(1).first else { continue }
        let box = obs.boundingBox
        // Vision boundingBox origin is bottom-left; convert to top-left (y=0 at top)
        let topY = 1.0 - (box.origin.y + box.size.height)
        results.append(OcrBox(
            text: candidate.string,
            x: Double(box.origin.x),
            y: Double(topY),
            w: Double(box.size.width),
            h: Double(box.size.height),
            confidence: candidate.confidence
        ))
    }
}

request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
request.minimumTextHeight = 0.012

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
    try handler.perform([request])
    let encoder = JSONEncoder()
    let data = try encoder.encode(results)
    if let jsonStr = String(data: data, encoding: .utf8) {
        print(jsonStr)
    }
} catch {
    fputs("Handler error: \(error)\n", stderr)
    exit(3)
}
