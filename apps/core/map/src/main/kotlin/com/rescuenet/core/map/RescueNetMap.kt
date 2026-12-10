package com.rescuenet.core.map

import android.content.Context
import android.os.Bundle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import okhttp3.OkHttpClient
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.module.http.HttpRequestUtil
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.PropertyFactory.circleColor
import org.maplibre.android.style.layers.PropertyFactory.circleRadius
import org.maplibre.android.style.layers.PropertyFactory.circleStrokeColor
import org.maplibre.android.style.layers.PropertyFactory.circleStrokeWidth
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.Point

private const val MARKER_SOURCE_ID = "rescuenet-markers"
private const val MARKER_LAYER_ID = "rescuenet-markers"
private const val COLOR_PROPERTY = "color"
private const val OSM_ATTRIBUTION = "© OpenStreetMap contributors"

/**
 * Mapa con teselas OSM y marcadores (ADR-008). Reenvía el ciclo de vida de la
 * pantalla a MapLibre, como exige MapView.
 */
@Composable
fun RescueNetMap(
    center: MapPoint,
    zoom: Double,
    markers: List<MapMarker>,
    modifier: Modifier = Modifier,
    /** false: mapa fijo (sin gestos), para ponerlo dentro de una pantalla que se desplaza. */
    interactive: Boolean = true,
    /** Toque en el mapa: por ejemplo, para fijar la ubicación de un incidente. */
    onMapClick: ((MapPoint) -> Unit)? = null,
    onEvent: (MapEvent) -> Unit = {},
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val currentOnEvent by rememberUpdatedState(onEvent)
    val currentOnMapClick by rememberUpdatedState(onMapClick)
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }

    val mapView = remember {
        initMapLibre(context)
        MapView(context).apply {
            onCreate(Bundle())
            addOnDidFinishLoadingStyleListener { currentOnEvent(MapEvent.StyleLoaded) }
            addOnDidBecomeIdleListener { currentOnEvent(MapEvent.Idle) }
            addOnDidFailLoadingMapListener { message -> currentOnEvent(MapEvent.LoadFailed(message)) }
            getMapAsync { loadedMap ->
                loadedMap.cameraPosition = CameraPosition.Builder()
                    .target(LatLng(center.latitude, center.longitude))
                    .zoom(zoom)
                    .build()
                loadedMap.uiSettings.setAllGesturesEnabled(interactive)
                loadedMap.addOnMapClickListener { latLng ->
                    val handler = currentOnMapClick ?: return@addOnMapClickListener false
                    handler(MapPoint(latLng.latitude, latLng.longitude))
                    true
                }
                loadedMap.setStyle(Style.Builder().fromJson(OSM_RASTER_STYLE_JSON)) { loadedStyle ->
                    loadedStyle.addSource(GeoJsonSource(MARKER_SOURCE_ID))
                    loadedStyle.addLayer(
                        CircleLayer(MARKER_LAYER_ID, MARKER_SOURCE_ID).withProperties(
                            circleRadius(9f),
                            circleColor(Expression.get(COLOR_PROPERTY)),
                            circleStrokeColor("#FFFFFF"),
                            circleStrokeWidth(2f),
                        ),
                    )
                    style = loadedStyle
                }
                map = loadedMap
            }
        }
    }

    // Ciclo de vida: MapView necesita onStart/onResume/onPause/onStop/onDestroy.
    DisposableEffect(lifecycle, mapView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> mapView.onStart()
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                Lifecycle.Event.ON_STOP -> mapView.onStop()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            mapView.onDestroy()
        }
    }

    Box(modifier) {
    AndroidView(
        factory = { mapView },
        modifier = Modifier.matchParentSize(),
        update = {
            val source = style?.getSourceAs<GeoJsonSource>(MARKER_SOURCE_ID) ?: return@AndroidView
            source.setGeoJson(
                FeatureCollection.fromFeatures(
                    markers.map { marker ->
                        Feature.fromGeometry(Point.fromLngLat(marker.point.longitude, marker.point.latitude), null, marker.id).apply {
                            addStringProperty(COLOR_PROPERTY, marker.colorHex)
                        }
                    },
                ),
            )
        },
    )
    // Atribución visible que pide la política de teselas de OSM (ADR-008).
    BasicText(
        OSM_ATTRIBUTION,
        style = TextStyle(fontSize = 10.sp, color = Color(0xFF333333)),
        modifier = Modifier.align(Alignment.BottomEnd).background(Color(0xCCFFFFFF)).padding(horizontal = 4.dp, vertical = 1.dp),
    )
    }
}

private var mapLibreInitialized = false

private fun initMapLibre(context: Context) {
    if (mapLibreInitialized) return
    MapLibre.getInstance(context.applicationContext)
    // La política de teselas de OSM pide un User-Agent que identifique la app (docs/08 RSK-08).
    HttpRequestUtil.setOkHttpClient(
        OkHttpClient.Builder()
            .addInterceptor { chain ->
                chain.proceed(chain.request().newBuilder().header("User-Agent", USER_AGENT).build())
            }
            .build(),
    )
    mapLibreInitialized = true
}

// Solo ASCII: las cabeceras HTTP no admiten acentos (OkHttp las rechaza).
private const val USER_AGENT = "RescueNet/0.1 (academic simulation; Android)"
