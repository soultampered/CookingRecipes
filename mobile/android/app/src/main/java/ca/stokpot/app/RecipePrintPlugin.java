package ca.stokpot.app;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashSet;
import java.util.Set;

// STO-148: the WebView's window.print() is a no-op, so lay the recipe HTML out in an
// offscreen WebView and hand it to the system print dialog (which includes Save as PDF).
@CapacitorPlugin(name = "RecipePrint")
public class RecipePrintPlugin extends Plugin {
    // Strong refs until each job's dialog finishes, so the WebView isn't collected mid-layout.
    private final Set<WebView> pending = new HashSet<>();

    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html");
        if (html == null) {
            call.reject("html is required");
            return;
        }
        String jobName = call.getString("jobName", "Recipe");

        getActivity().runOnUiThread(() -> {
            WebView view = new WebView(getActivity());
            pending.add(view);
            view.setWebViewClient(new WebViewClient() {
                private boolean started = false;

                @Override
                public void onPageFinished(WebView v, String url) {
                    if (started) return;
                    started = true;
                    PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintJob[] job = new PrintJob[1];
                    PrintDocumentAdapter inner = v.createPrintDocumentAdapter(jobName);
                    job[0] = manager.print(jobName, new PrintDocumentAdapter() {
                        @Override
                        public void onStart() {
                            inner.onStart();
                        }

                        @Override
                        public void onLayout(PrintAttributes oldAttrs, PrintAttributes newAttrs, CancellationSignal signal, LayoutResultCallback callback, Bundle extras) {
                            inner.onLayout(oldAttrs, newAttrs, signal, callback, extras);
                        }

                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal signal, WriteResultCallback callback) {
                            inner.onWrite(pages, destination, signal, callback);
                        }

                        @Override
                        public void onFinish() {
                            inner.onFinish();
                            pending.remove(v);
                            v.destroy();
                            if (job[0] != null && job[0].isCancelled()) call.reject("cancelled");
                            else call.resolve();
                        }
                    }, new PrintAttributes.Builder().build());
                }
            });
            view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }
}
