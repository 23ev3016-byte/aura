package app.aura.companion;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Aura ke server se chhoti baat, isi account ki chaabi ke saath. Background thread se bulao. */
final class Net {
    private Net() {
    }

    static String call(Context ctx, String method, String path, String json) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(BuildConfig.AURA_URL + path).openConnection();
        try {
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestMethod(method);
            c.setRequestProperty("User-Agent", "AuraAndroid/" + BuildConfig.VERSION_NAME);
            String token = MessageListener.prefs(ctx).getString("token", "");
            if (!token.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + token);
            if (json != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.getOutputStream().write(json.getBytes(StandardCharsets.UTF_8));
            }
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] b = new byte[8192];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
                return out.toString("UTF-8");
            }
        } finally {
            c.disconnect();
        }
    }
}
