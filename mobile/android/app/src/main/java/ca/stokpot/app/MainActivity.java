package ca.stokpot.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // STO-148: local plugin, registered before the bridge starts.
        registerPlugin(RecipePrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
