@echo off
REM Finch CLI for Windows (Finch IDE family)
setlocal EnableExtensions
set "VERSION=1.1.0"
set "SLUG=%FINCH_IDE%"
if "%SLUG%"=="" set "SLUG=%FINCH_PRODUCT%"
if "%SLUG%"=="" set "SLUG=finch-code"

if /I "%~1"=="--version"  goto :version
if /I "%~1"=="-v"         goto :version
if /I "%~1"=="version"    goto :version
if /I "%~1"=="--help"     goto :help
if /I "%~1"=="-h"         goto :help
if /I "%~1"=="help"       goto :help
if /I "%~1"=="list"       goto :list
if /I "%~1"=="upgrade"    goto :upgrade
if /I "%~1"=="docker"     goto :docker
if /I "%~1"=="ide"        goto :ide

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=."
if /I "%TARGET%"=="open" (
  set "TARGET=%~2"
  if "%TARGET%"=="" set "TARGET=."
)
goto :open

:version
echo finch %VERSION%
exit /b 0

:help
echo Finch CLI v%VERSION%
echo.
echo Usage:
echo   finch [path]                 Open a file/folder in the default Finch IDE
echo   finch open [path]            Open a file/folder in the default Finch IDE
echo   finch ide ^<slug^> [path]      Open a file/folder in a specific Finch IDE
echo   finch list                   List supported IDE slugs
echo   finch upgrade [slug]         Upgrade an IDE (downloads latest installer)
echo   finch docker ...             Run finch-docker helper
echo.
echo Env:
echo   FINCH_IDE / FINCH_PRODUCT    Default IDE slug (default: finch-code)
exit /b 0

:list
echo finch-code             Finch Code              (finch-code.exe)
echo finch-script           Finch Script            (finch-script.exe)
echo finch-pyde             Finch Pyde              (finch-pyde.exe)
echo finch-rustygo          Finch Rustygo           (finch-rustygo.exe)
echo finch-cmonster         Finch CMonster          (finch-cmonster.exe)
echo finch-cup-of-java      Finch Cup of Java       (finch-cup-of-java.exe)
echo finch-database         Finch Database          (finch-database.exe)
echo finch-webby            Finch Webby             (finch-webby.exe)
echo finch-shell            Finch Shell             (finch-shell.exe)
echo finch-docker           Finch Docker Support IDE(finch-docker-ide.exe)
echo finch-php              Finch PHP IDE           (finch-php.exe)
echo finch-etcetera         Finch Etcetera          (finch-etcetera.exe)
exit /b 0

:upgrade
set "USLUG=%~2"
if "%USLUG%"=="" set "USLUG=%SLUG%"
powershell -ExecutionPolicy Bypass -Command "$env:FINCH_PRODUCT='%USLUG%'; irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/upgrade.ps1 | iex"
exit /b %ERRORLEVEL%

:docker
shift
set "DOCKER_HELPER=%LOCALAPPDATA%\FinchCode\bin\finch-docker.cmd"
if exist "%DOCKER_HELPER%" (
  call "%DOCKER_HELPER%" %1 %2 %3 %4 %5 %6 %7 %8 %9
  exit /b %ERRORLEVEL%
)
echo finch-docker helper not found. Install with:
echo   powershell -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/docker.ps1 | iex"
exit /b 1

:ide
set "SLUG=%~2"
if "%SLUG%"=="" set "SLUG=finch-code"
set "TARGET=%~3"
if "%TARGET%"=="" set "TARGET=."
goto :open

:open
call :resolve "%SLUG%"
if "%EXE_NAME%"=="" (
  echo Unknown Finch IDE slug: %SLUG%
  echo Run: finch list
  exit /b 1
)
set "APP=%LOCALAPPDATA%\Programs\%PRODUCT_NAME%\%EXE_NAME%"
if exist "%APP%" goto :launch
set "APP=%LOCALAPPDATA%\%PRODUCT_NAME%\%EXE_NAME%"
if exist "%APP%" goto :launch
set "APP=%ProgramFiles%\%PRODUCT_NAME%\%EXE_NAME%"
if exist "%APP%" goto :launch
echo %PRODUCT_NAME% not found.
echo Install with PowerShell:
echo   $env:FINCH_PRODUCT='%SLUG%'; irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/install.ps1 ^| iex
exit /b 1

:launch
start "" "%APP%" "%TARGET%"
echo Opening in %PRODUCT_NAME%: %TARGET%
exit /b 0

:resolve
set "EXE_NAME="
set "PRODUCT_NAME="
if /I "%~1"=="finch-code"        (set "EXE_NAME=Finch Code.exe" & set "PRODUCT_NAME=Finch Code" & exit /b 0)
if /I "%~1"=="finch-script"      (set "EXE_NAME=Finch Script.exe" & set "PRODUCT_NAME=Finch Script" & exit /b 0)
if /I "%~1"=="finch-pyde"        (set "EXE_NAME=Finch Pyde.exe" & set "PRODUCT_NAME=Finch Pyde" & exit /b 0)
if /I "%~1"=="finch-rustygo"     (set "EXE_NAME=Finch Rustygo.exe" & set "PRODUCT_NAME=Finch Rustygo" & exit /b 0)
if /I "%~1"=="finch-cmonster"    (set "EXE_NAME=Finch CMonster.exe" & set "PRODUCT_NAME=Finch CMonster" & exit /b 0)
if /I "%~1"=="finch-cup-of-java" (set "EXE_NAME=Finch Cup of Java.exe" & set "PRODUCT_NAME=Finch Cup of Java" & exit /b 0)
if /I "%~1"=="finch-database"    (set "EXE_NAME=Finch Database.exe" & set "PRODUCT_NAME=Finch Database" & exit /b 0)
if /I "%~1"=="finch-webby"       (set "EXE_NAME=Finch Webby.exe" & set "PRODUCT_NAME=Finch Webby" & exit /b 0)
if /I "%~1"=="finch-shell"       (set "EXE_NAME=Finch Shell.exe" & set "PRODUCT_NAME=Finch Shell" & exit /b 0)
if /I "%~1"=="finch-docker"      (set "EXE_NAME=Finch Docker Support IDE.exe" & set "PRODUCT_NAME=Finch Docker Support IDE" & exit /b 0)
if /I "%~1"=="finch-php"         (set "EXE_NAME=Finch PHP IDE.exe" & set "PRODUCT_NAME=Finch PHP IDE" & exit /b 0)
if /I "%~1"=="finch-etcetera"    (set "EXE_NAME=Finch Etcetera.exe" & set "PRODUCT_NAME=Finch Etcetera" & exit /b 0)
exit /b 0
