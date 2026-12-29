# ASHEN KINGDOMS
## Game Design Document — visión, sistemas y arquitectura

> **Estado del documento:** diseño de una primera versión completa y especificación del prototipo jugable implementado en este repositorio. Donde una función pertenece a una versión futura, se marca expresamente como tal.

---

## 1. Visión del juego

**ASHEN KINGDOMS** es un roguelite de exploración de partidas cortas, perspectiva top-down y estrategia ligera. El jugador controla a un explorador que sale de un pequeño asentamiento para investigar un mundo antiguo. Cada expedición combina descubrimiento, señales ambientales, decisiones de riesgo y un regreso que debe ser seguro.

La identidad no se construye copiando mecánicas de otros juegos. Las referencias conceptuales son la exploración sistemática, la progresión estratégica y la rejugabilidad de los roguelites, pero el mundo, los artefactos, la Awakening y el asentamiento tienen reglas propias.

### Promesa de experiencia

El jugador debe sentir que está **descubriendo un mundo**, no simplemente recorriendo un generador de niveles. La curiosidad nace de interpretar el entorno: humo, aves, luces y árboles rotos sugieren qué hay alrededor de la siguiente curva.

### Cuatro pilares

| Pilar | Qué hace el sistema | Decisión que genera |
| --- | --- | --- |
| **descubrimiento** | Niebla de tres estados, pistas ambientales, POI y conocimiento permanente. | ¿Investigo ahora o sigo buscando una pista mejor? |
| **Risk & Reward** | El botín solo se asegura al llegar al asentamiento; la Awakening sube con el tiempo y las acciones importantes. | ¿Aseguro lo obtenido o arriesgo una recompensa mayor? |
| **Emergent jugabilidad** | Terreno, rutas, enemigos, artefactos y eventos se combinan sin contenido enorme. | ¿Qué ruta y qué combinación de artefactos uso? |
| **Small Kingdom, Big Consequences** | Tres mejoras permanentes y artefactos desbloqueables, sin economía compleja. | ¿Qué capacidad permanente vale la pena comprar? |

### Pilares de diseño no negociables

- La exploración ocupa la mayor parte de la experiencia.
- Las pistas informan sin revelar automáticamente todo el contenido.
- Morir tiene consecuencias comprensibles, no borra toda la partida.
- Cada expedición ofrece una semilla, rutas y decisiones diferentes.
- No se añaden mecánicas solo para aumentar el número de funciones.

---

## 2. Bucle central de jugabilidad

```text
ASENTAMIENTO
   ↓
CONTRATO / SEMILLA
   ↓
EXPLORAR Y LEER PISTAS
   ↓
INVESTIGAR POI / COMBATIR / EVITAR
   ↓
OBTENER FRAGMENTO Y BOTÍN
   ↓
DECISIÓN: extracción O CONTINUAR
   ↓
ASENTAMIENTO → ASH / MEJORAS / NUEVO mapa
```

### Qué hace

El bucle convierte cada expedición en una secuencia de decisiones pequeñas: acercarse a una señal, entrar en una ruina, usar un recurso, pelear o retirarse.

### Cómo funciona

- El asentamiento es el punto inicial y final.
- El contrato **THE HOLLOW SHRINE** garantiza un objetivo: recuperar un fragmento antiguo del templo.
- El jugador puede ignorar el objetivo y explorar libremente.
- Al regresar se calculan Ash, recursos, artefactos y conocimiento.
- Si muere, pierde el botín no asegurado pero conserva conocimiento y mejoras anteriores.

### Recompensa y decisión

La recompensa inmediata es información y botín; la recompensa permanente son Ash, artefactos y opciones de asentamiento. La decisión central es si el siguiente paso vale el riesgo de permanecer fuera.

### Interacción con otros sistemas

La Awakening aumenta la presión; los artefactos alteran las opciones; las mejoras del asentamiento cambian la próxima expedición; los descubrimientos permanecen incluso después de una muerte.

### Problema potencial y solución

Si la extracción fuera demasiado fácil, no habría tensión. Por eso el botín queda sin asegurar hasta llegar a la casilla del asentamiento. Si fuera demasiado difícil, la muerte conserva conocimiento y una pequeña consolación de Ash.

---

## 3. Diseño de expediciones

### Contrato actual

**THE HOLLOW SHRINE**

> Luces extrañas han aparecido en un antiguo bosque.

- **Objetivo:** encontrar el fragmento antiguo dentro del templo.
- **Recompensa:** Ash adicional, Fragmento permanente y conocimiento.
- **Localización aproximada:** pistas de luz, aves y árboles rotos conducen hacia el templo.
- **Garantía:** cada mapa coloca un Ancient Temple accesible y una ruta desde el asentamiento.

### Flujo de una expedición

1. El Wanderer aparece en el asentamiento.
2. Recibe el rumor y puede leer el campo de notas.
3. Sale a explorar con visión inicial de tres casillas.
4. Interpreta señales y descubre POI.
5. Encuentra el templo y toma el fragmento.
6. Regresa a la casilla de extracción.
7. Recibe el resumen y comienza otra expedición.

### Duración objetivo

- **Prototipo:** una expedición corta de varios minutos; el objetivo de 10–15 minutos corresponde al contenido completo.
- **Versión futura:** más contratos, eventos y artefactos sin aumentar la complejidad de la interfaz.

### Problema potencial

Si el templo fuera siempre el punto más lejano y obvio, la exploración se volvería una rutina. Las pistas y los POI secundarios ofrecen rutas y recompensas alternativos; la semilla cambia la distribución.

---

## 4. Generación procedural del mundo

### Estructura

- Mapa de **20 × 20 casillas**.
- Semilla numérica reproducible.
- Terrenos: **Bosque, Montaña, Pantano**, más Road y Settlement como terrenos de conexión.
- Siete POI: campamento, shrine, den, tower, temple y dos secundarias.
- Cuatro tipos de pistas y recursos opcionales.
- Enemigos iniciales de los tres comportamientos básicos + Warden al final de la Awakening.

### Etapas del generador

1. Distribuir terreno base.
2. Crear regiones coherentes mediante caminatas de bioma.
3. Elegir asentamiento y templo lejano.
4. Trazar una carretera A* que puede atravesar montañas para garantizar conexión.
5. Colocar POI en casillas alcanzables.
6. Colocar pistas en casillas de aproximación cercanas, nunca sobre el POI.
7. Distribuir recursos y enemigos.
8. Calcular danger y verificar accesibilidad.

### States de niebla

| Estado | Significado | Presentación |
| --- | --- | --- |
| **UNKNOWN** | El jugador no conoce el terreno. | Obsidian casi vacío, sin contenido. |
| **REVEALED** | Conoce el terreno, pero no necesariamente su contenido. | Silueta apagada del bioma. |
| **DISCOVERED** | Ha visitado o investigado la casilla. | terreno completo y objetos legibles. |

### Decisiones y problemas

- **Decisión:** elegir entre seguir una ruta clara o adentrarse en un bioma con recursos.
- **Recompensa:** recursos, artefactos, conocimiento y accesos alternativos.
- **Problema:** mapas desconectados. Se resuelve con carretera garantizada y selección de POI solo en casillas alcanzables.
- **Problema:** pistas que revelan demasiado. Muestran dirección aproximada, no el tipo exacto ni el peligro.

---

## 5. Diseño de enemigos

| Enemigo | HP | Ataque | Comportamiento reconocible | Señal |
| --- | ---: | ---: | --- | --- |
| **Bone Stalker** | 8 | 3 | Detecta, carga hasta dos casillas y embiste. | Intent `CHARGING`. |
| **Wraith** | 10 | 3 | Atraviesa obstáculos y absorbe vida al dañar. | Intent de movimiento/ataque y retroalimentación de vida absorbida. |
| **Cultist** | 8 | 3 | Ataca a distancia si hay línea de visión. | Intent `RANGED ATTACK`. |
| **Ancient Guardian / Warden** | 28 | 5 | Lento, resistente y poderoso; aparece al llegar a 24. | Fase `THE WARDEN AWAKENS`. |

### Reglas de comportamiento

- Los enemigos tienen estados `IDLE`, `HUNTING` y `ENGAGED`.
- La intención se calcula antes de la fase enemiga y se muestra sobre el enemigo visible.
- Cada enemigo ejecuta **una acción por turno**.
- Si el jugador se aleja, el enemigo puede perder la intención y buscar de nuevo.
- El Warden no provoca derrota automática: el jugador todavía puede huir y extraer.

### Decisión que generan

¿Ataco, uso magia, me defiendo o cambio de posición? El jugador debe leer la intención antes de comprometer un turno.

### Problema potencial

Si los enemigos actuaran dos veces o sin avisar, el combate se sentiría injusto. La resolución usa una copia de la lista y respeta la intención mostrada; el renderizado nunca decide los turnos.

---

## 6. Combate en el mapa

No hay pantalla de combate independiente. El mapa, los sprites y el HUD permanecen visibles.

### Orden del turno

1. El jugador ejecuta una acción válida.
2. Se resuelve la acción y se actualiza la exploración.
3. Los enemigos ejecutan la intención ya mostrada.
4. Se actualiza la Awakening pasiva.
5. Se recalculan intenciones para el siguiente turno.
6. Se actualizan HUD, eventos y retroalimentación.

### Acciones

| Acción | Regla | Decisión |
| --- | --- | --- |
| **ATTACK** | Daño físico con ATK; requiere enemigo adyacente. | ¿Gano un turno de ataque o me quedo a salvo? |
| **DEFEND** | Reduce el siguiente daño recibido; mejora con Forge nivel 3. | ¿Aguanto el golpe o avanzo? |
| **MAGIC** | Cuesta 2 MAG, requiere línea de visión y empuja al objetivo. | ¿Gasto magia para controlar distancia? |
| **MOVEMENT** | Movimiento por casillas; puede evitar ataques y buscar rutas. | ¿Persigo, escape o cambio de ángulo? |

### Retroalimentación

- Texto flotante de daño y curación.
- Registro de combates en el panel izquierdo.
- Intención visual sobre enemigos.
- Toast de victoria, fase y objetos.
- Sonido procedural opcional; nunca es necesario para jugar.

### Problema potencial

Si las animaciones bloquearan la lógica, podrían producirse dobles acciones. La lógica es síncrona y serializable; las animaciones solo representan resultados y la UI ignores inputs repetidos.

---

## 7. Sistema de Awakening

Escala **0–24**. Cada acción importante y cada tres turnos fuera del asentamiento pueden aumentarla.

| Rango | Fase | Efecto |
| --- | --- | --- |
| 0–5 | **SILENCE** | El mundo permanece tranquilo. |
| 6–11 | **STIRRING** | Las criaturas detectan y se desplazan con más facilidad. |
| 12–17 | **THE HUNT** | Mayor agresividad y corrupción visual leve. |
| 18–23 | **ECLIPSE** | Corrupción fuerte y amenazas especiales. |
| 24+ | **THE WARDEN AWAKENS** | Aparece el Warden; la expedición sigue siendo escapable. |

### Decisión y recompensa

Acelerar para obtener una recompensa puede despertar algo peor. La recompensa es immediate; el coste es una expedición más peligrosa.

### Problemas potenciales

- **Escalada arbitraria:** se comunican fase, toast y cambios visuales.
- **Derrota automática a 24:** no existe; el Warden es una amenaza, no un derrota automática.
- **Demasiado ruido:** las notificaciones se limitan y el HUD siempre muestra valor y fase.

---

## 8. Artefactos

El jugador tiene **tres espacios activos**. Los artefactos modifican reglas, no solo estadísticas.

| Artefacto | Rareza | Efecto implementado |
| --- | --- | --- |
| **Hollow Lantern** | Común | +1 visión y revelación temprana de POI en terreno revelado. |
| **Moss Crown** | Común | Restaura 1 HP al entrar en Bosque. |
| **Crown of Ash** | Raro | +3 ATK, −6 HP máximo. |
| **Blind Compass** | Raro | Indica dirección y distancia del POI no resuelto más cercano, sin revelar su peligro. |
| **Bone Heart** | Legendario | Restaura 3 HP al derrotar un enemigo. |

### Decisiones

- ¿Equipar poder a cambio de vida?
- ¿Conservar un artefacto en el mochila si ya hay tres activos?
- ¿Arriesgar una torre para obtenerlo o usar la vista como alternativa?

### Persistencia

Los artefactos nuevos se aseguran al extraer. Al morir se pierden los nuevos no desbloqueados; los artefactos y mejoras anteriores se conservan.

### Problema potencial

Un artefacto puramente numérico sería poco interesante. Por eso cada objeto cambia visión, movimiento, estadísticas, selección de objetivos o recuperación, y puede combinarse de forma distinta.

---

## 9. Puntos de interés

| POI | Opciones principales | Consecuencia |
| --- | --- | --- |
| **Abandoned Camp** | Buscar suministros / ayudar al explorador | Recursos y Awakening / HP a cambio de revelación |
| **Ancient Shrine** | Aceptar bendición / desacralizar el altar | Artefacto / recursos y daño, con más Awakening |
| **Monster Den** | Enfrentarse / retirarse | Combate y den resuelto / sin recompensa |
| **Forgotten Tower** | Buscar artefacto / escalar para obtener una vista general | Artefacto / revelación amplia |
| **Ancient Temple** | Tomar fragmento / dejar intacto | Objetivo y Awakening / mantener la opción abierta |

### Reglas de cada encuentro

- Presentación breve y legible.
- Dos o tres opciones cuando corresponde.
- Consecuencias visibles antes de elegir.
- Recompensa, conocimiento o cambio real en el mundo.
- Sin textos largos ni elecciones puramente cosméticas.

### Problema potencial

Si todas las opciones dieran la misma reward, la decisión sería ficticia. Cada POI tiene un trade-off entre recursos, información, artefacto, HP y Awakening.

---

## 10. Asentamiento y progresión permanente

La moneda permanente es **ASH**. No hay trabajadores, mantenimiento, producción, diplomacia ni múltiples ciudades.

| Edificio | Niveles | Efecto real |
| --- | --- | --- |
| **Cartographer** | 0–3 | +1 casilla de visión por nivel. |
| **Forge** | 0–3 | +2 HP máximo por nivel; ATK additional desde nivel 2; DEFEND más fuerte en nivel 3. |
| **Shrine** | 0–3 | +2 MAG máximo por nivel; MAGIC additional desde nivel 2. |

Costs de mejora: **6 / 12 / 20 Ash** por nivel.

### Decisión

¿Invertir en información, supervivencia o magia? La progresión abre estrategias, no solo números.

### Descubrimientos permanentes

Se guardan tipos de POI, enemigos, pistas, biomas y artefactos desbloqueados. El fragmento y los runs completados también persisten.

### Problema potencial

Una economía grande distraería del juego. Se limitan a tres mejoras lineales y una moneda.

---

## 11. Muerte y extracción

### Extracción voluntaria

Al estar en la casilla del asentamiento:

- Se calculan Ash por POI, pistas, enemigos, recursos y fragmento.
- Se aseguran artefactos nuevos y recursos.
- Se actualiza progreso permanente.
- Se muestra un resumen y se puede comenzar otra expedición.

### Muerte

- Se pierde el botín no asegurado.
- Se pierden los artefactos nuevos no desbloqueados.
- Se conservan notas de campo, descubrimientos y desbloqueos anteriores.
- Se recibe una consolación pequeña de Ash cuando hay conocimiento.
- Se muestra claramente qué se perdió y qué se conservó.

### Problema potencial

Si la muerte borra todo, una partida de diez minutos parece desperdiciada. La conservación del conocimiento y la consolación mantienen el siguiente paso significativo.

---

## 12. Balance inicial

### Wanderer base

- HP 20 / ATK 4 / DEF 1 / MAG 2.
- MAG máximo 6 en el prototipo base.
- Visión inicial 3 casillas.

### Awakening

- Passive: +1 cada tres turnos fuera.
- Acciones de POI: aproximadamente +1 a +4.
- Máximo: 24.

### Combate

- Golpe normal del Wanderer: ATK.
- Daño enemigo: ataque − DEF, con DEFEND reduciendo el golpe.
- Combate normal objetivo: 3–6 turnos.
- Warden: resistente y peligroso, pero escapable.

### Ash

La fórmula de extracción combina:

```text
4 base
+ 2 por POI descubierto
+ 1 por pista
+ 2 por enemigo derrotado
+ 12 por fragmento
+ valor de recursos
```

### Problema potencial

Si el jugador muere antes de aprender, la consolación y los notas evitan que la siguiente expedición empiece desde cero. El balance debe validarse con partidas reales, no solo con números.

---

## 13. Flujos de UX

### Primeros 30 segundos

1. Se ve el asentamiento y el título.
2. Se lee: explorar, conseguir el fragmento y volver.
3. Se pulsa **BEGIN EXPEDITION**.
4. El Wanderer y el mapa están visibles inmediatamente.

### Primer descubrimiento rápido

La visión inicial revela terreno y puede mostrar una pista cercana. La nota aparece en NOTAS DE CAMPO y la casilla se puede inspeccionar con clic.

### Flujo de interacción

```text
CERCA DE POI → indicador E → panel con opciones → elegir → consecuencia → HUD actualizado
```

### Flujo de combate

```text
ENEMIGO VISIBLE → intención mostrada → ATTACK / DEFEND / MAGIC / MOVEMENT → fase enemiga → retroalimentación
```

### Flujo de extracción

```text
CASILLA DEL ASENTAMIENTO → E / EXTRACT → resumen de recompensa → SECURE & RETURN → RESULT → ASENTAMIENTO
```

### Problemas UX evitados

- Botones sin función.
- Ventanas genéricas sin estilo.
- Se evita un HUD pixelado ilegible: el HUD HTML conserva tipografía compacta y contraste.
- Entradas duplicados: se ignora `event.repeat` y se cancela el movimiento automático al abrir una ventana.

---

## 14. Dirección de arte

### Paleta cerrada

| Nombre | HEX |
| --- | --- |
| Obsidian | `#171C19` |
| Deep Moss | `#34483A` |
| Olive | `#687C54` |
| Dust | `#B1A477` |
| Bone | `#D8CBA6` |
| Rust | `#A65C43` |

### Reglas

- Máximo seis colores principales.
- Sin gradientes, bloom, sombras realistas ni texturas fotográficas.
- Sprites pequeños y reconocibles.
- `CanvasTexture` procedural con `NearestFilter`.
- Cámara ortográfica estable.
- Render interno de **384 × 216**, escalado preservando la proporción.
- Capas independientes para terreno, objetos, personajes y efectos.
- La corrupción de la Awakening usa píxeles Rust, no efectos realistas.

### Identidad visual

Pocas formas, mucho espacio visual y una interfaz sobria. El mundo parece austero porque cada color y cada silueta tienen una función de lectura.

---

## 15. Arquitectura técnica

### Separación de responsabilidades

```text
core/       tipos serializables, constantes, RNG y eventos
 game/       WorldGen, Fog, Exploration, Movement, Combat, Awakening,
             Artifacts, Inventory, Interactions, Extraction, Settlement, Persistence
             Game.ts coordina los sistemas independientes
 gfx/        Renderer Three.js y Textures procedurales
 ui/         UIClass vanilla TypeScript
game state  →  eventos  →  renderer + UI
```

### Reglas

- No hay instancias de Three.js en `GameState`.
- Las animaciones representan resultados; no controlan turnos.
- No hay dependencias circulares entre lógica y render.
- TypeScript estricto.
- LocalStorage validado al cargar.
- No React, backend ni assets externos.

### Persistencia

El progreso permanente se guarda. La expedición activa no se serializa en esta primera versión; al recargar se vuelve al asentamiento con el progreso permanente.

---

## 16. Roadmap de desarrollo

| Milestone | Contenido | Estado del prototipo |
| --- | --- | --- |
| **M1** | Escena Three.js, cámara, cuadrícula, terrenos y movimiento | Implementado |
| **M2** | Generación procedural, semilla y fog of war | Implementado |
| **M3** | POI y environmental clues | Implementado |
| **M4** | Interacciones y objetivo principal | Implementado |
| **M5** | Awakening y enemigos | Implementado |
| **M6** | Combate y artefactos | Implementado |
| **M7** | Extracción, asentamiento y persistencia | Implementado |
| **M8** | UI, retroalimentación y pulido | Implementado para el alcance MVP |

### Próximos pasos

1. Persistir y reanudar expediciones activas.
2. Añadir más contratos y variantes de eventos.
3. Profundizar sinergias entre artefactos.
4. Añadir controles táctiles.
5. Ajustar balance con pruebas de juego.
6. Ampliar enemigos y biomas solo si mejoran las decisiones.

---

## 17. Alcance MVP

### Incluido y jugable

- Proyecto TypeScript + Vite + Three.js.
- Mapa 20 × 20 con semilla reproducible.
- Bosque, Montaña y Pantano.
- Wanderer controlable por teclado y ratón.
- Niebla de tres estados.
- Cuatro señales ambientales y Notas de campo.
- Cinco tipos de POI.
- Objetivo THE HOLLOW SHRINE garantizado.
- Awakening 0–24 con cinco fases y Warden.
- Combate en el mapa con tres enemigos básicos.
- Cinco artefactos con efectos reales.
- Inventario de tres ranuras activos.
- Extracción, muerte y recompensa.
- Tres mejoras de asentamiento con Ash.
- LocalStorage validado.
- HUD HTML/CSS, ventanas superpuestas y retroalimentación visual.
- README y tests de aceptación.

### Fuera del MVP

- Economías complejas, trabajadores o diplomacia.
- Múltiples ciudades.
- Contenido de 20 artefactos ya implementado.
- Biomas futuros como Ruins, Wasteland, Desert o Frozen Lands.
- Secuencias cinematográficas o música externa.

> El criterio final es priorizar un mundo pequeño, atractivo y completamente funcional sobre un mundo grande con sistemas incompletos.
