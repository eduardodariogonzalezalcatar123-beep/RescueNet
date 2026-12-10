// Proyecto Gradle de las apps Android de RescueNet (docs/09 §A.1, §A.3).
// Se abre en Android Studio la carpeta apps/. La web de la TV (smart-tv/web)
// vive en esta carpeta pero NO es un módulo Gradle: la gestiona npm.

pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "rescuenet-apps"

include(":mobile")                  // Administrador (smartphone)
include(":smartwatch")              // Brigadista (Wear OS, independiente)
include(":smart-tv:android-shell")  // App contenedora WebView para Android TV (ADR-009)
include(":core:model")              // DTO compartidos (kotlinx.serialization, R-06)
include(":core:network")            // Cliente REST + Socket.IO (H1.4 en adelante)
include(":core:sync")               // Foto inicial + eventos, versiones, desfase de reloj
include(":core:map")                // MapLibre Native aislado en un AndroidView (ADR-008)
include(":core:session")            // Sesión cifrada con el Android Keystore (teléfono y reloj, H5-B)
