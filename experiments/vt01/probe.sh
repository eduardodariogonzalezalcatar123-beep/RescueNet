# VT-01: prueba de red desde un emulador o dispositivo Android (docs/08 §5).
# Se ejecuta DENTRO del dispositivo, con las herramientas del sistema (toybox nc):
#
#   adb push experiments/vt01/probe.sh /data/local/tmp/
#   adb shell sh /data/local/tmp/probe.sh <IP-del-servidor> [peticiones]
#
# Hace N peticiones GET /api/v1/health al puerto 3000 e informa cuántas
# respondieron "status: ok" y el tiempo medio por petición.
HOST=$1
N=${2:-20}
if [ -z "$HOST" ]; then
  echo "Uso: sh probe.sh <IP-del-servidor> [peticiones]"
  exit 2
fi
OK=0
T0=$(date +%s%N)
for i in $(seq 1 "$N"); do
  R=$(printf 'GET /api/v1/health HTTP/1.0\r\nHost: %s\r\n\r\n' "$HOST" | nc -w 5 "$HOST" 3000 2>/dev/null)
  case "$R" in *'"status":"ok"'*) OK=$((OK + 1)) ;; esac
done
T1=$(date +%s%N)
echo "$HOST: $OK/$N ok, media $(( (T1 - T0) / N / 1000000 )) ms por petición"
[ "$OK" -eq "$N" ]
