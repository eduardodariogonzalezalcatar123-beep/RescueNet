// Mapa del smartphone: MapLibre Native dentro de un AndroidView de Compose (ADR-008).
// Ninguna clase de MapLibre sale de este módulo: si se cambia de biblioteca
// (p. ej. a maplibre-compose), el cambio queda aquí.
plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.rescuenet.core.map"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        minSdk = 33
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures { compose = true }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    // Solo para el texto de atribución (BasicText); ya llega a la app con material3.
    implementation(libs.compose.foundation)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.maplibre.android)
    // MapLibre descarga las teselas con OkHttp; se le da un cliente con User-Agent propio (política de OSM).
    implementation(libs.okhttp)
    testImplementation(libs.junit)
}
