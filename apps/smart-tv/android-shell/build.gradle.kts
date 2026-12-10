// App contenedora para Android TV: solo un WebView con la web servida en /tv (ADR-009).
// AGP 9 compila Kotlin por sí mismo ("built-in Kotlin"): no se aplica el plugin kotlin-android.
import java.net.URI

plugins {
    alias(libs.plugins.android.application)
}

// Servidor sugerido la primera vez que se abre la app (revisión de H6-H, 2026-12-10): la
// dirección real se escribe en la pantalla "Servidor" de la TV y se guarda en el dispositivo.
//   ./gradlew :smart-tv:android-shell:installDebug -Prescuenet.tvServerUrl=http://192.168.1.83:3000
// Por omisión, el emulador en la misma máquina que el servidor (10.0.2.2 es el host).
val tvServerUrl: String = providers.gradleProperty("rescuenet.tvServerUrl").getOrElse("http://10.0.2.2:3000").trimEnd('/')
URI(tvServerUrl).let { uri ->
    require(uri.scheme == "http" && !uri.host.isNullOrBlank() && uri.path.isNullOrEmpty()) {
        "rescuenet.tvServerUrl debe ser http://<host>:<puerto>, sin ruta (recibido: $tvServerUrl)"
    }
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
        buildConfigField("String", "DEFAULT_SERVER_URL", "\"$tvServerUrl\"")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation(project(":core:model"))
    implementation(libs.androidx.core.ktx)
    testImplementation(libs.junit)
}
