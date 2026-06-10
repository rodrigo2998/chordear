# ChordEar

Detector de acordes de guitarra en tiempo real. Escucha el micrófono desde el
navegador y muestra el acorde detectado, su lectura en español, las notas que lo
componen y un cromagrama en vivo de las 12 notas.

## Requisitos

- Python 3 (solo para el servidor local)
- Un navegador moderno con Web Audio API (Chrome, Firefox, Edge, Safari)

## Cómo ejecutarla

```bash
python3 run.py
```

Se abre el navegador en `http://localhost:8765`. Pulsa "Comenzar a escuchar",
acepta el permiso de micrófono y toca un acorde dejándolo sonar 1-2 segundos.

El micrófono solo funciona en `localhost` o `https`, por eso hace falta el
servidor local en vez de abrir `index.html` directamente.

## Acordes que reconoce

Mayor, menor, disminuido, aumentado, sus2, sus4, power chord (5), 7, maj7, m7,
m7b5, dim7, mMaj7, 6, m6 y add9, en las 12 tonalidades.

## Cómo funciona

1. Captura el micrófono con Web Audio API (sin cancelación de eco ni supresión
   de ruido, que alterarían el espectro de la guitarra).
2. Aplica una FFT de 16384 puntos (~2.9 Hz de resolución).
3. Calcula la saliencia de cada nota sumando su fundamental y sus primeros
   armónicos, y la proyecta a un cromagrama de 12 notas.
4. Compara el cromagrama (similitud coseno) contra plantillas de 16 calidades de
   acorde por 12 fundamentales, con bono a la nota más grave detectada.
5. Muestra el acorde solo cuando gana la votación de los últimos frames, para
   evitar parpadeos durante el ataque de las cuerdas.

## Limitaciones

- No detecta cuerdas individuales: con un solo micrófono las seis cuerdas se
  mezclan en una sola señal. Muestra todas las notas del acorde en su lugar.
- Funciona mejor en ambientes silenciosos y con el acorde sonando 1-2 segundos.
- Los acordes con muchas extensiones (9, 11, 13) se aproximan a la calidad de
  7a mas cercana.

## Estructura

- `index.html` - interfaz
- `style.css` - estilos
- `app.js` - captura de audio, análisis y detección de acordes
- `test_logic.js` - pruebas de la lógica de detección
- `run.py` - servidor local que sirve la app y abre el navegador

Hay una versión más detallada de esta documentación en `DETALLES.md`.
