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
    implementation(project(":core:model"))
    // Socket.IO queda aislado en este módulo (docs/08 RSK-05): las apps no lo ven.
    implementation(libs.socket.io.client)
    // Fuerza OkHttp 5 (el cliente de Socket.IO trae OkHttp 3); se usará también para REST.
    implementation(libs.okhttp)
    api(libs.kotlinx.coroutines.core)
    testImplementation(libs.junit)
}
