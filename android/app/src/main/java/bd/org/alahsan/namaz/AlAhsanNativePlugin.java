package bd.org.alahsan.namaz;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Small native helpers the web layer cannot do itself:
 * app info, Android settings screens, battery-optimization state and native Google sign-in.
 * Never requests a permission on its own; every screen opens only when the user taps a button.
 */
@CapacitorPlugin(name = "AlAhsanNative")
public class AlAhsanNativePlugin extends Plugin {

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        Context ctx = getContext();
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            r.put("versionName", pi.versionName);
            r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
        } catch (Exception e) {
            r.put("versionName", "");
        }
        r.put("hasFirebase", BuildConfig.HAS_FIREBASE);
        r.put("sdkInt", Build.VERSION.SDK_INT);
        r.put("manufacturer", Build.MANUFACTURER);
        r.put("model", Build.MODEL);
        call.resolve(r);
    }

    private void start(PluginCall call, Intent intent, Intent fallback) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            if (fallback != null) {
                try {
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallback);
                    call.resolve();
                    return;
                } catch (Exception ignored) { /* fall through */ }
            }
            call.reject("Settings screen not available on this phone");
        }
    }

    private Intent appDetails() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        start(call, appDetails(), null);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        String channel = call.getString("channelId");
        Intent i;
        if (Build.VERSION.SDK_INT >= 26 && channel != null && !channel.isEmpty()) {
            i = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_CHANNEL_ID, channel);
        } else if (Build.VERSION.SDK_INT >= 26) {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        } else {
            i = appDetails();
        }
        i.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        start(call, i, appDetails());
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject r = new JSObject();
        r.put("ignoring", pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        call.resolve(r);
    }

    /** Opens the system list where the user can set the app to "Unrestricted" (no special permission needed). */
    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        start(call, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), appDetails());
    }

    /** Google account picker → Google ID token (audience: the web OAuth client used by Supabase). */
    @PluginMethod
    public void googleSignIn(PluginCall call) {
        String clientId = call.getString("webClientId");
        String nonce = call.getString("nonce");
        if (clientId == null || clientId.isEmpty()) {
            call.reject("webClientId missing");
            return;
        }
        if (getActivity() == null) {
            call.reject("no activity");
            return;
        }
        GetSignInWithGoogleOption.Builder option = new GetSignInWithGoogleOption.Builder(clientId);
        if (nonce != null && !nonce.isEmpty()) option.setNonce(nonce);
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option.build()).build();
        CredentialManager manager = CredentialManager.create(getContext());
        manager.getCredentialAsync(getActivity(), request, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (credential instanceof CustomCredential
                        && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(credential.getData());
                            JSObject r = new JSObject();
                            r.put("idToken", g.getIdToken());
                            r.put("email", g.getId());
                            r.put("name", g.getDisplayName());
                            call.resolve(r);
                        } catch (Exception e) {
                            call.reject("Invalid Google credential", e);
                        }
                    } else {
                        call.reject("Unexpected credential type");
                    }
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) call.reject("cancelled", "CANCELLED");
                    else call.reject(e.getMessage() == null ? "Google sign-in failed" : e.getMessage(), e.getType());
                }
            });
    }
}
