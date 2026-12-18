package app.mileagetracker;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class AppShellPluginTest {

    @Test
    public void readsThaiReceiptNamesFromFilenameStar() {
        // As sent by GET /api/expenses/:id/attachments/:attachmentId (encodeURIComponent of the stored name).
        String disposition = "attachment; filename*=UTF-8''%E0%B9%83%E0%B8%9A%E0%B9%80%E0%B8%AA%E0%B8%A3%E0%B9%87%E0%B8%88%20%E0%B8%99%E0%B9%89%E0%B8%B3%E0%B8%A1%E0%B8%B1%E0%B8%99.jpg";
        assertEquals("ใบเสร็จ น้ำมัน.jpg", AppShellPlugin.fileName("https://x/api/expenses/1/attachments/2", disposition, "image/jpeg"));
    }

    @Test
    public void keepsPlusSigns() {
        assertEquals("a+b.pdf", AppShellPlugin.fileName("https://x/a", "attachment; filename*=UTF-8''a%2Bb.pdf", "application/pdf"));
    }
}
