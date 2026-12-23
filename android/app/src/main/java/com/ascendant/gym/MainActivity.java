package com.ascendant.gym;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdater.class);   // in-app updater: download, verify, open Android's installer
        super.onCreate(savedInstanceState);
        // Android Back: the app closes a sheet or goes to the previous screen first (window.ascBack in views.js).
        // Only on the Home screen does Back leave, and then the app stays in memory, so a running rest timer survives.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web == null) { moveTaskToBack(true); return; }
                web.evaluateJavascript("!!(window.ascBack && window.ascBack())", handled -> { if (!"true".equals(handled)) moveTaskToBack(true); });
            }
        });
    }
}
