plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
dependencyLocking { lockAllConfigurations() }
dependencies { testImplementation("junit:junit:4.13.2") }
android {
    namespace = "org.vergissmeinnicht.tv"
    compileSdk = 35
    buildFeatures { buildConfig = true }
    val ambientCatalogueUrl = providers.gradleProperty("vmnAmbientCatalogueUrl").getOrElse("")
    require(ambientCatalogueUrl.isEmpty() || ambientCatalogueUrl.matches(Regex("https://[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]+")))
    androidResources { noCompress += "mp4" }
    defaultConfig {
        applicationId = "org.vergissmeinnicht.tv"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        manifestPlaceholders["tvAppLabel"] = "VMN · Open horizon"
        buildConfigField("String", "AMBIENT_CATALOGUE_URL", "\"$ambientCatalogueUrl\"")
    }
    buildTypes.named("debug") {
        if (providers.gradleProperty("tvAmbientPreview").orNull == "true") {
            applicationIdSuffix = ".ambient"
            manifestPlaceholders["tvAppLabel"] = "VMN TV Ambient Preview"
        } else if (providers.gradleProperty("tvPreview").orNull == "true") {
            applicationIdSuffix = ".offline"
            manifestPlaceholders["tvAppLabel"] = "VMN TV Offline Preview"
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
