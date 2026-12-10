// App contenedora para Android TV: solo un WebView con la web servida en /tv (ADR-009).
// AGP 9 compila Kotlin por sí mismo ("built-in Kotlin"): no se aplica el plugin kotlin-android.
import java.net.URI

plugins {
    alias(libs.plugins.android.application)
}

// Servidor de la TV fijado al compilar (decisión H6-H, revisión de ADR-009), como el reloj (H5-A):
//   ./gradlew :smart-tv:android-shell:installDebug -Prescuenet.tvServerUrl=http://192.168.1.83:3000
// Por omisión, el emulador en la misma máquina que el servidor (10.0.2.2 es el host).
val tvServerUrl: String = providers.gradleProperty("rescuenet.tvServerUrl").getOrElse("http://10.0.2.2:3000").trimEnd('/')
val tvServerHost: String = URI(tvServerUrl).let { uri ->
    require(uri.scheme == "http" && !uri.host.isNullOrBlank() && uri.path.isNullOrEmpty()) {
        "rescuenet.tvServerUrl debe ser http://<host>:<puerto>, sin ruta (recibido: $tvServerUrl)"
    }
    uri.host
}

/**
 * Genera la Network Security Config: HTTP sin cifrar solo hacia el servidor de la demo;
 * cualquier otro host (las teselas de OSM, por ejemplo) exige HTTPS (ADR-011, decisión 3).
 * Misma tarea que la del reloj; cada app la declara en su propio script de compilación.
 */
abstract class TvNetworkSecurityConfig : DefaultTask() {
    @get:Input
    abstract val serverHost: Property<String>

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun generate() {
        val xml = outputDir.get().dir("xml").asFile.apply { mkdirs() }.resolve("network_security_config.xml")
        xml.writeText(
            """
            |<?xml version="1.0" encoding="utf-8"?>
            |<!-- Generado al compilar (smart-tv/android-shell/build.gradle.kts, decisión H6-H). No editar. -->
            |<network-security-config>
            |    <base-config cleartextTrafficPermitted="false" />
            |    <domain-config cleartextTrafficPermitted="true">
            |        <domain includeSubdomains="false">${serverHost.get()}</domain>
            |    </domain-config>
            |</network-security-config>
            |""".trimMargin(),
        )
    }
}

val generateNetworkSecurityConfig = tasks.register<TvNetworkSecurityConfig>("generateNetworkSecurityConfig") {
    serverHost.set(tvServerHost)
    outputDir.set(layout.buildDirectory.dir("generated/nsc/res"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(generateNetworkSecurityConfig, TvNetworkSecurityConfig::outputDir)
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
        buildConfigField("String", "SERVER_URL", "\"$tvServerUrl\"")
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
