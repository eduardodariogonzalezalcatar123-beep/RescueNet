// App del brigadista (Wear OS, independiente del teléfono: ADR-003).
// AGP 9 compila Kotlin por sí mismo ("built-in Kotlin"): no se aplica el plugin kotlin-android.
import java.net.URI

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// Servidor del reloj fijado al compilar (decisión H5-A, ADR-011): no se escribe en el reloj.
//   ./gradlew :smartwatch:installDebug -Prescuenet.watchServerUrl=http://192.168.1.83:3000
// Por omisión, el emulador en la misma máquina que el servidor (10.0.2.2 es el host).
val watchServerUrl: String = providers.gradleProperty("rescuenet.watchServerUrl").getOrElse("http://10.0.2.2:3000").trimEnd('/')
val watchServerHost: String = URI(watchServerUrl).let { uri ->
    require(uri.scheme == "http" && !uri.host.isNullOrBlank() && uri.path.isNullOrEmpty()) {
        "rescuenet.watchServerUrl debe ser http://<host>:<puerto>, sin ruta (recibido: $watchServerUrl)"
    }
    uri.host
}

/**
 * Genera la Network Security Config: HTTP sin cifrar solo hacia el servidor de la
 * demo; cualquier otro host exige HTTPS (ADR-011, decisión 3).
 */
abstract class WatchNetworkSecurityConfig : DefaultTask() {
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
            |<!-- Generado al compilar (smartwatch/build.gradle.kts, decisión H5-A). No editar. -->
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

val generateNetworkSecurityConfig = tasks.register<WatchNetworkSecurityConfig>("generateNetworkSecurityConfig") {
    serverHost.set(watchServerHost)
    outputDir.set(layout.buildDirectory.dir("generated/nsc/res"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.res?.addGeneratedSourceDirectory(generateNetworkSecurityConfig, WatchNetworkSecurityConfig::outputDir)
    }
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
        buildConfigField("String", "SERVER_URL", "\"$watchServerUrl\"")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

// Android ya incluye org.json: se excluye la copia antigua que trae el cliente de Socket.IO.
configurations.configureEach {
    exclude(group = "org.json", module = "json")
}

dependencies {
    implementation(project(":core:model"))
    implementation(project(":core:network"))
    implementation(project(":core:sync"))
    implementation(project(":core:session"))
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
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

// Las pruebas de los ViewModel responden con los ejemplos reales del servidor (H4-D).
val fixturesDir = rootProject.projectDir.resolve("../shared/fixtures")
tasks.withType<Test>().configureEach {
    systemProperty("rescuenet.fixturesDir", fixturesDir.absolutePath)
    inputs.dir(fixturesDir).withPropertyName("fixtures")
}
