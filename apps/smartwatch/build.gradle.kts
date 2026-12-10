// App del brigadista (Wear OS, independiente del teléfono: ADR-003).
// AGP 9 compila Kotlin por sí mismo ("built-in Kotlin"): no se aplica el plugin kotlin-android.
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.rescuenet.watch"
    // 37.1: lo exige Compose 1.13 (las bibliotecas piden compilar contra la versión menor 37.1).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "com.rescuenet.watch"
        minSdk = 33
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures { compose = true }
}

// Android ya incluye org.json: se excluye la copia antigua que trae el cliente de Socket.IO.
configurations.configureEach {
    exclude(group = "org.json", module = "json")
}

dependencies {
    implementation(project(":core:model"))
    implementation(project(":core:network"))
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.wear.compose.foundation)
    implementation(libs.wear.compose.material3)
    implementation(libs.wear.ongoing)
    implementation(libs.play.services.location)
    testImplementation(libs.junit)
}
