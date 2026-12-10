package com.rescuenet.mobile.ui.common

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

/**
 * Permiso de red local de Android 17 (API 37; hallazgo de H1, VT-02): sin él, las
 * conexiones a IP privadas fallan por tiempo de espera. En versiones anteriores no existe.
 */
const val LOCAL_NETWORK_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK"
private const val LOCAL_NETWORK_PERMISSION_SINCE_API = 37

val localNetworkPermissionApplies: Boolean get() = Build.VERSION.SDK_INT >= LOCAL_NETWORK_PERMISSION_SINCE_API

fun Context.hasLocalNetworkPermission(): Boolean =
    !localNetworkPermissionApplies || checkSelfPermission(LOCAL_NETWORK_PERMISSION) == PackageManager.PERMISSION_GRANTED
