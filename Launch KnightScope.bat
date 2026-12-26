@echo off
title KnightScope Chess Analysis Board
cd /d "%~dp0"
echo Starting KnightScope Chess Analysis Board (Stockfish 19 WASM)...
echo Close this window whenever you want to stop the local app.
start "" http://localhost:5173
npm run dev
