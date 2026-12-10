// App contenedora para Android TV: solo un WebView con la web servida en /tv (ADR-009).
// AGP 9 compila Kotlin por sí mismo ("built-in Kotlin"): no se aplica el plugin kotlin-android.
plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "com.rescuenet.tv"
    // 37.1: lo exige Compose 1.13 (las bibliotecas piden compilar contra la versión menor 37.1).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "com.rescuenet.tv"
        minSdk = 33
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":core:model"))
    implementation(libs.androidx.core.ktx)
    testImplementation(libs.junit)
}
