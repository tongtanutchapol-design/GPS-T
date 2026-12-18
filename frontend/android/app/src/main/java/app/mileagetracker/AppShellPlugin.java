package app.mileagetracker;

import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import com.getcapacitor.Plugin;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** What a browser does for the web app but a WebView does not: file downloads, printing, retry after an offline launch. */
@CapacitorPlugin(name = "AppShell")
public class AppShellPlugin extends Plugin {

    private static final Pattern UTF8_FILENAME = Pattern.compile("filename\\*=UTF-8''([^;]+)", Pattern.CASE_INSENSITIVE);

    @Override
    public void load() {
        getBridge().getWebView().addJavascriptInterface(new Js(), "MileageAndroid");
        // window.print() does nothing in a WebView: route it to Android printing (which also offers "Save as PDF").
        getBridge().addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageLoaded(WebView view) {
                    view.evaluateJavascript("window.print = function () { MileageAndroid.print(); };", null);
                }
            }
        );
    }

    /** CSV exports and receipts are links to /api/... on the site: a WebView would open them as a page, so save them instead. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String site = Uri.parse(getBridge().getServerUrl()).getHost();
        if (url.getPath() == null || !url.getPath().startsWith("/api/") || !url.getHost().equals(site)) return null;
        new Thread(() -> download(url.toString())).start();
        return true;
    }

    private void download(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            String cookie = CookieManager.getInstance().getCookie(url); // the httpOnly session cookie
            if (cookie != null) conn.setRequestProperty("Cookie", cookie);
            if (conn.getResponseCode() != 200) throw new Exception("HTTP " + conn.getResponseCode());
            String type = conn.getContentType();
            String mime = type == null ? "application/octet-stream" : type.split(";")[0].trim();
            String name = fileName(url, conn.getHeaderField("Content-Disposition"), mime);

            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            Uri file = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (file == null) throw new Exception("cannot create the file");
            try (InputStream in = conn.getInputStream(); OutputStream out = getContext().getContentResolver().openOutputStream(file)) {
                byte[] buf = new byte[16384];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            }
            toast("บันทึก " + name + " ในโฟลเดอร์ Download แล้ว");
            Intent view = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(file, mime)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(view);
            } catch (ActivityNotFoundException ignored) {
                // No app opens this type (e.g. CSV): the file is in Downloads.
            }
        } catch (Exception e) {
            toast("ดาวน์โหลดไม่สำเร็จ: " + e.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** The server sends filename*=UTF-8''... for receipts (Thai names), which URLUtil does not read. */
    static String fileName(String url, String disposition, String mime) {
        if (disposition != null) {
            Matcher m = UTF8_FILENAME.matcher(disposition);
            if (m.find()) {
                try {
                    return URLDecoder.decode(m.group(1), "UTF-8");
                } catch (Exception ignored) {
                    // fall through to the generic parser
                }
            }
        }
        return URLUtil.guessFileName(url, disposition, mime);
    }

    private void toast(String text) {
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), text, Toast.LENGTH_LONG).show());
    }

    private class Js {

        @JavascriptInterface
        public void print() {
            getActivity()
                .runOnUiThread(() -> {
                    PrintManager printer = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                    printer.print("Mileage Tracker", getBridge().getWebView().createPrintDocumentAdapter("Mileage Tracker"), null);
                });
        }

        /** "ลองใหม่" on offline.html. */
        @JavascriptInterface
        public void reload() {
            getActivity().runOnUiThread(() -> getBridge().getWebView().loadUrl(getBridge().getServerUrl()));
        }
    }
}
