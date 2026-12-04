// Prints the text visible in an image, one recognised line per output line.
// scripts/ios-launch-check.sh runs it on the build Mac against a simulator
// screenshot, so the build log can say what the app is showing (and whether
// iOS has put a prompt in front of it) without anyone opening the picture.
//
//   xcrun swift scripts/ios-screen-text.swift build/launch-check/launch.png
//
// It tries the accurate recogniser first and the fast one if that fails or
// finds nothing: a build machine is often a virtual Mac, where the accurate
// one may not be able to start.
import Foundation
import ImageIO
import Vision

func complain(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

guard CommandLine.arguments.count > 1 else {
    complain("usage: ios-screen-text.swift <image>")
    exit(2)
}
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    complain("cannot read the image at \(url.path)")
    exit(1)
}

func recognise(_ image: CGImage, _ level: VNRequestTextRecognitionLevel, _ name: String) -> [String] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = level
    request.usesLanguageCorrection = false
    do {
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    } catch {
        complain("text recognition (\(name)) failed: \(error)")
        return []
    }
    var lines: [String] = []
    for observation in request.results ?? [] {
        if let line = observation.topCandidates(1).first?.string {
            lines.append(line)
        }
    }
    if lines.isEmpty {
        complain("text recognition (\(name)) found no text in a \(image.width)x\(image.height) image")
    }
    return lines
}

var lines = recognise(image, .accurate, "accurate")
if lines.isEmpty {
    lines = recognise(image, .fast, "fast")
}
for line in lines {
    print(line)
}
exit(lines.isEmpty ? 1 : 0)
