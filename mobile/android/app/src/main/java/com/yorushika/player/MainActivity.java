package com.yorushika.player;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(YoruMobilePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
