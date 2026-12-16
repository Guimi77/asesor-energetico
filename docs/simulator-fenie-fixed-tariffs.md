# Tarifario fijo Feníe en el simulador
1. Un administrador abre **Configuración → Tarifario fijo Feníe** y elige el PDF.
2. Contrasta los precios diarios de potencia, los precios de energía sin impuestos y la vigencia. Indica desde qué fecha puede aplicarse el tarifario, guarda un borrador y actívalo expresamente al terminar la revisión.
3. En **Simulador EBT → Comparar con un fijo de Feníe**, selecciona producto y fecha de oferta e introduce kW, kWh y días comparables. Puedes tomar los datos ya preparados en el simulador si coinciden las tarifas de acceso.
4. Si el producto tiene límites, aporta consumo anual acreditado y, si se requiere, su reparto P3. Las franjas Comercial/Descanso son propias de Feníe: no se deducen de los P1–P6 regulados. Para 3.0TDVE se exige recarga pública acreditada y acceso propio.

Se calcula solo potencia y energía antes de impuestos. La comparación no genera un acuerdo ni toca la oferta de Energía BT, el histórico ni el maestro. Las indexadas no entran como precios fijos. Una versión caducada no se aplica ni se sustituye con otra anterior.

## Seguridad y despliegue
El PDF no se envía al servidor: se usa PDF.js localmente y solo se guardan precios estructurados, fechas y el estado. El despliegue requiere la migración `private_fenie_fixed_tariffs` en el Supabase del Asesor. El catálogo queda vacío hasta que un administrador importe y active el documento. Solo el personal interno accede a ofertas activas; los borradores y la activación son exclusivos de administración. El repositorio y las pruebas contienen únicamente datos sintéticos.
