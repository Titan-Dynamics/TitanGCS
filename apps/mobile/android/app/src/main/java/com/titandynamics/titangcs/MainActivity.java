package com.titandynamics.titangcs;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    private int ground = Color.parseColor("#101112");
    private boolean light;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeLinksPlugin.class);
        super.onCreate(savedInstanceState);
        // without it the page's viewport makes it wider and not smaller, and a phone's is drawn at a part of its size
        bridge.getWebView().getSettings().setUseWideViewPort(true);
        // there is no server behind the page: what apps/web's answers at /relay/ is answered here
        bridge.setWebViewClient(
            new BridgeWebViewClient(bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    WebResourceResponse relayed = Relay.answer(request);
                    return relayed != null ? relayed : super.shouldInterceptRequest(view, request);
                }
            }
        );
        ServiceWorkerController.getInstance().setServiceWorkerClient(
            new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                    WebResourceResponse relayed = Relay.answer(request);
                    return relayed != null ? relayed : bridge.getLocalServer().shouldInterceptRequest(request);
                }
            }
        );
    }

    /**
     * Android draws its bars over the window, and Capacitor's SystemBars keeps the page between them: what shows behind them is the window's own
     * ground. `light`: it is a light one, and what the bars show is dark.
     */
    void colorBars(int ground, boolean light) {
        this.ground = ground;
        this.light = light;
        View window = getWindow().getDecorView();
        window.setBackgroundColor(ground);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), window);
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
    }

    /** SystemBars colors them by the system's light or dark then. */
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        getWindow().getDecorView().post(() -> colorBars(ground, light));
    }

    /** With links open the page goes on while it is not in front: its heartbeats are what holds off the aircraft's failsafe. */
    @Override
    public void onPause() {
        super.onPause();
        if (LinkService.running && bridge != null) bridge.getWebView().resumeTimers();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (LinkService.running && bridge != null) {
            bridge.getWebView().onResume();
            bridge.getWebView().resumeTimers();
        }
    }
}
