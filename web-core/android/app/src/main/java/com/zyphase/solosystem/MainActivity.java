package com.zyphase.solosystem;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.zyphase.solosystem.lockdown.LockdownPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LockdownPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
