# Experimentos de la Fase 2

Páginas y código **desechables** de las verificaciones VT-01…VT-06 (docs/08 §5,
docs/09). No forman parte de las apps ni del servidor. Resultados en
[docs/fase2/H1-verificaciones.md](../docs/fase2/H1-verificaciones.md).

| Carpeta | Verificación | Cómo se ejecuta |
|---|---|---|
| `vt01/` | Red: los dispositivos llegan al servidor | `adb push experiments/vt01/probe.sh /data/local/tmp/` y `adb shell sh /data/local/tmp/probe.sh <IP-del-servidor>` |
| `vt04/` | WebView de Android TV + MapLibre GL JS | `npm run vt04` (puerto 5174) y, en la TV: `adb shell am start -n com.rescuenet.tv/.vt.Vt04Activity -e url http://<IP>:5174/` |
