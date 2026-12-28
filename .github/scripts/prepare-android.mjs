import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const project = JSON.parse(process.env.PROJECT_JSON || '{}');
if (
  typeof project.name !== 'string' ||
  typeof project.applicationId !== 'string' ||
  typeof project.site !== 'string' ||
  typeof project.icon !== 'string' ||
  project.iconType !== 'image/jpeg' ||
  !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(project.applicationId) ||
  project.site.length > 40000 ||
  project.icon.length > 64000
) {
  throw new Error('Invalid or oversized Android build request');
}

const escapeXml = (value) =>
  value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[char]);

const root = 'build-project';
const files = new Map([
  ['settings.gradle', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }
rootProject.name = 'VortexAndroidApp'
include ':app'
`],
  ['gradle.properties', 'org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\n'],
  ['build.gradle', "plugins { id 'com.android.application' version '8.7.3' apply false }\n"],
  ['app/build.gradle', `plugins { id 'com.android.application' }
android {
    namespace 'app.studio'
    compileSdk 35
    defaultConfig {
        applicationId '${project.applicationId}'
        minSdk 24
        targetSdk 28
        versionCode 1
        versionName '1.0'
    }
}
`],
  ['app/src/main/AndroidManifest.xml', `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application android:label="${escapeXml(project.name.slice(0, 80))}" android:icon="@drawable/icon" android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name="app.studio.MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`],
  ['app/src/main/java/app/studio/MainActivity.java', `package app.studio;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                }
                return false;
            }
        });
        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }
}
`],
  ['app/src/main/assets/index.html', project.site],
]);

const icon = Buffer.from(project.icon, 'base64');
if (icon.length < 4 || icon.length > 48000 || icon[0] !== 0xff || icon[1] !== 0xd8 || icon[2] !== 0xff) {
  throw new Error('Invalid app icon');
}

for (const [path, contents] of files) {
  const destination = join(root, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, contents);
}
const iconPath = join(root, 'app/src/main/res/drawable/icon.jpg');
await mkdir(dirname(iconPath), { recursive: true });
await writeFile(iconPath, icon);
