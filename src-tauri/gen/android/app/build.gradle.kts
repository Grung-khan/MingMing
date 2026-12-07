import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val signingProps = Properties().apply {
    val propFile = file("../../../../android/release-signing.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 35
    namespace = "com.mingming.app"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.mingming.app"
        minSdk = 24
        targetSdk = 35
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    val ksFile = file("../../../../android/${signingProps.getProperty("storeFile", "")}")
    if (ksFile.exists()) {
        signingConfigs {
            create("release") {
                storeFile = ksFile
                storePassword = signingProps.getProperty("storePassword", "")
                keyAlias = signingProps.getProperty("keyAlias", "")
                keyPassword = signingProps.getProperty("keyPassword", "")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
            if (ksFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    buildFeatures {
        buildConfig = true
    }
    lint {
        disable += "NullSafeMutableLiveData"
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")

val targetAbi = System.getenv("TAURI_TARGET_ABI")
    ?: tauriProperties.getProperty("tauri.target.abi", "")
if (targetAbi.isNotEmpty()) {
    val keepAbis = listOf("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
    fun stripAbis() {
        val jniRoot = file("src/main/jniLibs")
        if (!jniRoot.exists()) return
        val libDir = File(jniRoot, "lib")
        if (!libDir.exists()) return
        for (child in libDir.listFiles() ?: emptyArray()) {
            if (child.isDirectory && child.name in keepAbis && child.name != targetAbi) {
                logger.lifecycle("Stripping ABI: ${child.name}")
                child.deleteRecursively()
            }
        }
    }
    stripAbis()
    afterEvaluate {
        for (task in tasks) {
            val n = task.name.lowercase()
            if (n.startsWith("package") && (n.endsWith("apk") || n.endsWith("bundle"))) {
                task.doFirst { stripAbis() }
            }
        }
    }
}