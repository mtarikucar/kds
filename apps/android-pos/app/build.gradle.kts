plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.hummytummy.pos"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.hummytummy.pos"
        // Sunmi V2 / T2 / D2 and iMin Swift/D4 ship Android 7.1+.
        minSdk = 24
        targetSdk = 35
        versionCode = (System.getenv("ANDROID_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("ANDROID_VERSION_NAME") ?: "1.0.0"
        buildConfigField("String", "APP_URL", "\"${System.getenv("HUMMY_APP_URL") ?: "https://hummytummy.com/login"}\"")
        buildConfigField("String", "APP_HOST", "\"${System.getenv("HUMMY_APP_HOST") ?: "hummytummy.com"}\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with the debug key unless a release keystore is configured,
            // so CI can always produce an installable APK for side-loading.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
