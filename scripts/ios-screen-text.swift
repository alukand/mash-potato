// Prints the text visible in an image, one recognised line per output line.
// scripts/ios-launch-check.sh runs it on the build Mac against a simulator
// screenshot, so the build log can say what the app is showing (and whether
// iOS has put a prompt in front of it) without anyone opening the picture.
//
//   xcrun swift scripts/ios-screen-text.swift build/launch-check/launch.png
import Foundation
import ImageIO
import Vision

guard CommandLine.arguments.count > 1 else {
    FileHandle.standardError.write(Data("usage: ios-screen-text.swift <image>\n".utf8))
    exit(2)
}
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    FileHandle.standardError.write(Data("cannot read the image\n".utf8))
    exit(1)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
do {
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
} catch {
    FileHandle.standardError.write(Data("text recognition failed: \(error)\n".utf8))
    exit(1)
}
for observation in request.results ?? [] {
    if let line = observation.topCandidates(1).first?.string {
        print(line)
    }
}
