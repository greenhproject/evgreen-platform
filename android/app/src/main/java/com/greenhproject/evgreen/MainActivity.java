package com.greenhproject.evgreen;

import android.os.Bundle;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Los encabezados de la web llegan hasta detrás de la hora y la batería
        // (safe-area-inset-top). Con un WebView anterior al 140 Capacitor deja
        // esa franja vacía: aquí se le da el verde de EVGreen.
        findViewById(android.R.id.content).setBackgroundColor(ContextCompat.getColor(this, R.color.evgreen_status_bar));
    }
}
