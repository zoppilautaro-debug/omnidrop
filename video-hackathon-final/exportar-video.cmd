@echo off
rem Arma el video con lo que haya en clips/ y lo guarda como omnidrop-cuarto-corte.mp4. Los pasos estan en 00-LEEME.md.
chcp 65001 >nul
title OmniDrop - exportar el video
node --no-warnings "%~dp0montaje\exportar.mjs"
pause
