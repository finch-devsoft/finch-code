@echo off
REM Finch Code CLI for Windows
setlocal
if "%~1"=="--version" (
  echo finch-code 1.0.0
  exit /b 0
)
if "%~1"=="--help" (
  echo Finch Code CLI
  echo Usage: finch [path]
  echo   finch .            Open current folder
  echo   finch open [path]  Open path in Finch Code
  exit /b 0
)
set TARGET=%~1
if "%TARGET%"=="" set TARGET=.
if "%TARGET%"=="open" set TARGET=%~2
if "%TARGET%"=="" set TARGET=.
set APP=%LOCALAPPDATA%\Programs\Finch Code\Finch Code.exe
if exist "%APP%" (
  start "" "%APP%" "%TARGET%"
  echo Opening in Finch Code: %TARGET%
  exit /b 0
)
set APP=%LOCALAPPDATA%\FinchCode\Finch Code.exe
if exist "%APP%" (
  start "" "%APP%" "%TARGET%"
  echo Opening in Finch Code: %TARGET%
  exit /b 0
)
echo Finch Code not found. Install from https://github.com/finch-devsoft/finch-code/releases
exit /b 1
