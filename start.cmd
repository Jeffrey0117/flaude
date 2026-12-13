@echo off
rem Starts Flaude in the background (it keeps running after this window closes).
rem Stop it with:  node "%~dp0bin\flaude.js" stop
node "%~dp0bin\flaude.js" start
