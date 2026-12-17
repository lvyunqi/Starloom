package com.mryunqi.starloom;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name="StarloomUpdate")
public class StarloomUpdatePlugin extends Plugin {
    private static final String APK = "https://lvyunqi.github.io/Starloom/starloom.apk";
    private final AtomicBoolean busy = new AtomicBoolean();
    private volatile boolean cancelled;
    private volatile File verified;

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void download(PluginCall call) {
        int code = call.getInt("code", 0);
        int size = call.getInt("size", 0);
        String hash = call.getString("sha256", "");
        if (code <= 0 || size < 1 || size > 100*1024*1024 || !hash.matches("[a-f0-9]{64}")) {
            call.reject("版本信息无效");
            return;
        }
        if (!busy.compareAndSet(false, true)) { call.reject("下载进行中"); return; }
        verified = null;
        cancelled = false;
        new Thread(() -> {
            File apk = new File(getContext().getCacheDir(), "starloom-update.apk");
            HttpURLConnection connection = null;
            String error = null;
            try {
                connection = (HttpURLConnection)new URL(APK + "?v=" + hash).openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(15000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestProperty("Accept-Encoding","identity");
                if (connection.getResponseCode() != 200) throw new java.io.IOException();
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                int total = 0;
                long last = 0;
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[32768];
                    int count;
                    while (!cancelled && (count = in.read(buf)) != -1) {
                        total += count;
                        if (total > size) throw new SecurityException();
                        out.write(buf,0,count);
                        sha.update(buf,0,count);
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now-last >= 100 || total == size) {
                            JSObject progress = new JSObject();
                            progress.put("bytes",total);
                            notifyListeners("progress",progress);
                            last = now;
                        }
                    }
                }
                if (total != size || !String.format("%064x",new java.math.BigInteger(1,sha.digest())).equals(hash))
                    throw new SecurityException();
                PackageManager pm = getContext().getPackageManager();
                PackageInfo current = pm.getPackageInfo(getContext().getPackageName(),PackageManager.GET_SIGNATURES);
                PackageInfo next = pm.getPackageArchiveInfo(apk.getAbsolutePath(),PackageManager.GET_SIGNATURES);
                if (next == null || !current.packageName.equals(next.packageName) || code <= current.versionCode ||
                    next.versionCode != code || current.signatures == null || current.signatures.length == 0 ||
                    !Arrays.equals(current.signatures,next.signatures)) throw new SecurityException();
            } catch (SecurityException e) {
                error = "安装包校验失败，请重新检查更新";
            } catch (Exception e) {
                error = "下载失败，请检查网络和可用空间";
            } finally {
                if (connection != null) connection.disconnect();
                if (cancelled) error = "已取消下载";
                if (error == null) verified = apk;
                else apk.delete();
                busy.set(false);
                if (error == null) call.resolve();
                else call.reject(error);
            }
        }, "StarloomDownload").start();
    }

    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void install(PluginCall call) {
        try {
            File apk = verified;
            if (apk == null || !apk.isFile()) { call.reject("请重新下载安装包","MISSING"); return; }
            if (needsPermission()) {
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
                startActivityForResult(call,settings,"afterSettings");
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",apk);
            Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("无法打开安装界面，请检查系统安装权限");
        }
    }

    @ActivityCallback
    private void afterSettings(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (needsPermission()) call.reject("需要允许星茧安装应用，授权后即可继续");
        else install(call);
    }

    @Override
    protected void handleOnDestroy() { cancelled = true; }
}
