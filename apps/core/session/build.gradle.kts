// Guardado cifrado de la sesión con el Android Keystore (ADR-004, H4-B), compartido
// por el smartphone y el reloj (decisión H5-B). Sin dependencias adicionales.
plugins {
    alias(libs.plugins.android.library)
}

android {
    namespace = "com.rescuenet.core.session"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        // El mismo mínimo que el teléfono y el reloj.
        minSdk = 33
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
