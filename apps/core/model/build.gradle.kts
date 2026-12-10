import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// Módulo Kotlin puro (sin Android): se puede probar en la JVM sin emulador.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    // api: RescueNetJson y los DTO forman parte de la API pública de este módulo.
    api(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
}

// Las pruebas leen los ejemplos reales del servidor (shared/fixtures, decisión H4-D).
val fixturesDir = rootProject.projectDir.resolve("../shared/fixtures")
tasks.test {
    systemProperty("rescuenet.fixturesDir", fixturesDir.absolutePath)
    inputs.dir(fixturesDir).withPropertyName("fixtures")
}
