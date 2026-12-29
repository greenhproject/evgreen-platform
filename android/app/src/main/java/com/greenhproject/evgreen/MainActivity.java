package com.greenhproject.evgreen;

import android.os.Bundle;
import android.view.View;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int TOP_BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        reserveStatusBarArea();
    }

    /**
     * Desde Android 15 la app dibuja de borde a borde y la barra de estado es
     * transparente. Se reserva esa franja con el verde de EVGreen para que la
     * hora y la batería se lean siempre y no tapen los controles de las
     * pantallas que empiezan arriba del todo (mapa, monitor de carga).
     *
     * El margen superior se entrega ya consumido; el inferior sigue llegando a
     * la web, que lo usa en env(safe-area-inset-bottom). En Android 14 o
     * anterior el sistema ya reserva la franja y aquí llega 0.
     */
    private void reserveStatusBarArea() {
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(ContextCompat.getColor(this, R.color.evgreen_status_bar));
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets bars = insets.getInsets(TOP_BARS);
            view.setPadding(0, bars.top, 0, 0);
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(TOP_BARS, Insets.of(bars.left, 0, bars.right, bars.bottom))
                .build();
        });
    }
}
