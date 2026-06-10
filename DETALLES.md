# ChordEar 🎸

Detector de acordes de guitarra en tiempo real. Escucha el micrófono y muestra:

- **Nomenclatura** del acorde (`C`, `Cm`, `Cmaj7`, `Cm7`, `C7`, `Cdim`, `Caug`, `Cm7b5`…)
- **Lectura en español** ("Do mayor", "Do menor séptima", "Do semidisminuido"…)
- **Calidad / modo** del acorde
- **Notas que lo componen** con su función armónica (fundamental, 3ª menor, 5ª justa, 7ª menor…)
- **Cromagrama** en vivo de las 12 notas detectadas

## Cómo ejecutarla

```bash
python3 run.py
```

Se abre el navegador en `http://localhost:8765`. Pulsa **🎤 Comenzar a escuchar**,
acepta el permiso de micrófono y toca un acorde dejándolo sonar 1–2 segundos.

> El micrófono solo funciona en `localhost` o `https`, por eso hace falta el
> servidor local en lugar de abrir `index.html` directamente.

## Acordes que reconoce

| Símbolo | Lectura | Intervalos |
|---|---|---|
| C | Do mayor | 1 - 3 - 5 |
| Cm | Do menor | 1 - b3 - 5 |
| Cdim | Do disminuido | 1 - b3 - b5 |
| Caug | Do aumentado | 1 - 3 - #5 |
| Csus2 / Csus4 | Do suspendido 2ª / 4ª | 1 - 2 - 5 / 1 - 4 - 5 |
| C5 | Do quinta (power chord) | 1 - 5 |
| C7 | Do séptima (dominante) | 1 - 3 - 5 - b7 |
| Cmaj7 | Do mayor séptima | 1 - 3 - 5 - 7 |
| Cm7 | Do menor séptima | 1 - b3 - 5 - b7 |
| Cm7b5 | Do semidisminuido | 1 - b3 - b5 - b7 |
| Cdim7 | Do disminuido séptima | 1 - b3 - b5 - bb7 |
| CmMaj7 | Do menor con séptima mayor | 1 - b3 - 5 - 7 |
| C6 / Cm6 | Do sexta / Do menor sexta | 1 - 3 - 5 - 6 / 1 - b3 - 5 - 6 |
| Cadd9 | Do mayor con novena añadida | 1 - 2 - 3 - 5 |

(En las 12 tonalidades.)

## Cómo funciona

1. **Captura**: Web Audio API toma el micrófono sin cancelación de eco ni
   supresión de ruido (alterarían el espectro de la guitarra).
2. **FFT** de 16384 puntos (~2.9 Hz de resolución).
3. **Saliencia por nota**: para cada nota entre E2 y E5 se suma la energía de su
   fundamental y sus primeros 4 armónicos — así las notas realmente pulsadas
   destacan sobre los armónicos de otras cuerdas.
4. **Cromagrama**: la saliencia se proyecta a 12 clases de nota y se suaviza en
   el tiempo.
5. **Plantillas**: se compara (similitud coseno) contra plantillas ponderadas de
   16 calidades de acorde × 12 fundamentales, con bono si la nota más grave
   detectada coincide con la fundamental (eso también desambigua C6 vs Am7, que
   tienen las mismas notas).
6. **Estabilidad**: el acorde se muestra solo cuando gana la votación de los
   últimos frames, para evitar parpadeos durante el ataque de las cuerdas.

## Limitaciones conocidas

- **Detección por cuerda individual no es posible** con un solo micrófono: las
  seis cuerdas se mezclan en una sola señal. Eso requiere una pastilla
  hexafónica (Roland GK, etc.). La app muestra en su lugar todas las notas del
  acorde detectado.
- Funciona mejor en ambientes silenciosos y con el acorde sonando 1–2 segundos.
- Los acordes con muchas extensiones (9, 11, 13 completos) se aproximan a la
  calidad de 7ª más cercana.

## Consejos de uso

- Rasguea o arpegia el acorde y déjalo sonar; el ataque inicial es ruidoso.
- Si detecta el relativo (ej. `Am7` en vez de `C6`), asegúrate de que la
  fundamental suene en el bajo.
- Sube el volumen de la guitarra o acércate al micrófono si la barra de nivel
  apenas se mueve.
