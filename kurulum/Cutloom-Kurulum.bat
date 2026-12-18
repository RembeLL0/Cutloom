@echo off
chcp 65001 >nul
title Cutloom kurulumu
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0kurulum.ps1" %*
echo.
pause
