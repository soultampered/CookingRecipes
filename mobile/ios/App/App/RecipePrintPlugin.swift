import Capacitor
import UIKit

// STO-148: WKWebView's window.print() is a no-op, so render the recipe HTML with the system
// print UI. Its preview also offers Save to Files / Share as PDF.
@objc(RecipePrintPlugin)
public class RecipePrintPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RecipePrintPlugin"
    public let jsName = "RecipePrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    @objc func print(_ call: CAPPluginCall) {
        guard let html = call.getString("html") else {
            call.reject("html is required")
            return
        }
        let jobName = call.getString("jobName") ?? "Recipe"
        let anchor = call.getObject("anchor")

        DispatchQueue.main.async {
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = jobName

            // @media print zeroes the body margin; put it back as page insets.
            let formatter = UIMarkupTextPrintFormatter(markupText: html)
            formatter.perPageContentInsets = UIEdgeInsets(top: 36, left: 36, bottom: 36, right: 36)

            let controller = UIPrintInteractionController.shared
            controller.printInfo = info
            controller.printFormatter = formatter

            let completion: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                if let error = error {
                    call.reject(error.localizedDescription)
                } else if completed {
                    call.resolve()
                } else {
                    call.reject("cancelled")
                }
            }

            let presented: Bool
            if UIDevice.current.userInterfaceIdiom == .pad, let view = self.bridge?.webView {
                // iPad shows a popover, which needs a source rect.
                let rect: CGRect
                if let a = anchor,
                   let x = a["x"] as? Double, let y = a["y"] as? Double,
                   let w = a["width"] as? Double, let h = a["height"] as? Double {
                    rect = CGRect(x: x, y: y, width: w, height: h)
                } else {
                    rect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                }
                presented = controller.present(from: rect, in: view, animated: true, completionHandler: completion)
            } else {
                presented = controller.present(animated: true, completionHandler: completion)
            }
            // Already showing (double tap): the first call owns the dialog.
            if !presented {
                call.reject("cancelled")
            }
        }
    }
}
