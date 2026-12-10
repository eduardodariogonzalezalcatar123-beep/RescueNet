import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// Módulo Kotlin puro (sin Android): se puede probar en la JVM sin emulador.
plugins {
    alias(libs.plugins.kotlin.jvm)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    // api: el estado de conexión y los resultados de la API forman parte de su interfaz.
    api(project(":core:model"))
    api(project(":core:network"))
    testImplementation(libs.junit)
}

// Las pruebas parten de los ejemplos reales del servidor (shared/fixtures, H4-D).
val fixturesDir = rootProject.projectDir.resolve("../shared/fixtures")
tasks.test {
    systemProperty("rescuenet.fixturesDir", fixturesDir.absolutePath)
    inputs.dir(fixturesDir).withPropertyName("fixtures")
}
