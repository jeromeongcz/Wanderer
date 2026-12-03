import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

enum MaskError: Error { case unsupported, invalidArguments, noSubject, cannotWrite }

@available(macOS 14.0, *)
func mask() throws {
    guard CommandLine.arguments.count == 3 else { throw MaskError.invalidArguments }
    let source = URL(fileURLWithPath: CommandLine.arguments[1])
    let output = URL(fileURLWithPath: CommandLine.arguments[2])
    let handler = VNImageRequestHandler(url: source, orientation: .up)
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])
    guard let foreground = request.results?.first, !foreground.allInstances.isEmpty else { throw MaskError.noSubject }
    let mask = try foreground.generateScaledMaskForImage(forInstances: foreground.allInstances, from: handler)
    let image = CIImage(cvPixelBuffer: mask, options: [.colorSpace: NSNull()])
    guard let pixels = CIContext().createCGImage(image, from: image.extent, format: .RGBA8, colorSpace: nil),
          let writer = CGImageDestinationCreateWithURL(output as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { throw MaskError.cannotWrite }
    CGImageDestinationAddImage(writer, pixels, nil)
    guard CGImageDestinationFinalize(writer) else { throw MaskError.cannotWrite }
}

if #available(macOS 14.0, *) { try mask() } else { throw MaskError.unsupported }
