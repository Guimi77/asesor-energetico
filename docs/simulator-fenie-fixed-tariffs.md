# Tarifario fijo Feníe en el simulador
1. Un administrador abre **Configuración → Tarifario fijo Feníe** y elige el PDF.
2. Contrasta los precios diarios de potencia, los precios de energía sin impuestos y la vigencia. Indica desde qué fecha puede aplicarse el tarifario, guarda un borrador y actívalo expresamente al terminar la revisión.
3. En el selector principal del **Simulador EBT**, selecciona **Feníe Energía**, la oferta y la fecha. Usa tus kW, kWh y días comparables. Los productos con dos franjas propias abren un formulario separado, sin hacer equivalencias con P1–P6.
4. Si el producto tiene límites, aporta consumo anual acreditado y, si se requiere, su reparto P3. Las franjas Comercial/Descanso son propias de Feníe: no se deducen de los P1–P6 regulados. Para 3.0TDVE se exige recarga pública acreditada y acceso propio.

Se calcula solo potencia y energía antes de impuestos. La comparación no genera un acuerdo ni toca la oferta de Energía BT, el histórico ni el maestro. Las indexadas no entran como precios fijos. Una versión caducada no se aplica ni se sustituye con otra anterior.

## Seguridad y despliegue
El PDF no se envía al servidor: se usa PDF.js localmente y solo se guardan precios estructurados, fechas y el estado. El despliegue requiere la migración `private_fenie_fixed_tariffs` en el Supabase del Asesor. El catálogo queda vacío hasta que un administrador importe y active el documento. Solo el personal interno accede a ofertas activas; los borradores y la activación son exclusivos de administración. El repositorio y las pruebas contienen únicamente datos sintéticos.

## Buscar mejor oferta
1. Aplica una factura revisada para obtener potencias y precios unitarios actuales.
2. En **Consumos anuales**, completa los kWh de cada periodo (incluye 0 si consta que no hay consumo). También se admite un ejercicio completo revisado o usar **Consumo anual declarado**. Pasar de periodo facturado a anual conserva los precios de la factura revisada, no sus importes ni sus kWh.
3. Pulsa **Buscar mejor oferta**. La tabla ordena las ofertas fijas activas y aplicables de SEA y Feníe usando la misma potencia y el mismo reparto anual. **Usar oferta** selecciona el producto sin guardar, contratar o alterar la factura.

El coste actual de referencia aplica los precios unitarios de la factura al reparto anual introducido. Si faltan precios para periodos con cantidades positivas, se puede ordenar por coste, pero no se muestra ahorro. SEA usa los FEE que se hayan introducido; los pendientes se muestran como cero a efectos de simulación, no como una confirmación comercial. No se asigna FEE de SEA a Feníe. Las ofertas indexadas, no vigentes, pendientes de autorización o sin prueba de sus condiciones se excluyen y el motivo queda accesible.
