plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "xyz.distudio.iiii"
    compileSdk = 36
    defaultConfig {
        applicationId = "xyz.distudio.iiii"
        minSdk = 29
        targetSdk = 36
        versionCode = System.getenv("IIII_BUILD")?.toInt() ?: 1
        versionName = "0.3.0"
    }
    // One package per kind of phone: each carries its own Arch. x86 is only the test phone on a computer.
    flavorDimensions += "cpu"
    productFlavors {
        create("arm") { dimension = "cpu"; ndk { abiFilters += "arm64-v8a" } }
        create("x86") { dimension = "cpu"; ndk { abiFilters += "x86_64" } }
    }
    // For real phones: Android takes an update only when the same key signed it. The password lies beside the key file.
    val ours = System.getenv("IIII_KEYSTORE")?.let { keys ->
        signingConfigs.create("ours") {
            storeFile = file(keys)
            storePassword = file(keys.removeSuffix(".keystore") + ".password").readText().trim()
            keyAlias = System.getenv("IIII_KEY_ALIAS") ?: "dii-chat"
            keyPassword = storePassword
        }
    }
    buildTypes { release { signingConfig = ours } }
    // The packed Arch is read straight out of the package file, so it must lie there unpressed.
    androidResources { noCompress += "zst" }
    packaging {
        jniLibs {
            // Android starts programs only from the app's library folder, and only once they lie there as files.
            useLegacyPackaging = true
            keepDebugSymbols += "**/libproot*.so"
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
