package bd.org.alahsan.namaz;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin (settings screens, battery optimization, native Google sign-in).
        registerPlugin(AlAhsanNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
