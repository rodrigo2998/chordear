#!/usr/bin/env python3
"""Lanza ChordEar: sirve la app en localhost y abre el navegador.

El micrófono solo funciona en contextos seguros (https o localhost),
por eso no basta con abrir index.html directamente.
"""
import http.server
import socketserver
import webbrowser
import os

PORT = 8765

os.chdir(os.path.dirname(os.path.abspath(__file__)))

handler = http.server.SimpleHTTPRequestHandler
with socketserver.TCPServer(("127.0.0.1", PORT), handler) as httpd:
    url = f"http://localhost:{PORT}"
    print(f"ChordEar corriendo en {url}  (Ctrl+C para salir)")
    webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
