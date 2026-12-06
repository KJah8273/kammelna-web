@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0tools\serve-webgl.py" --open
  goto :done
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0tools\serve-webgl.py" --open
  goto :done
)
echo Python 3 is required for this local launcher. Install it from python.org,
echo or host the Builds\WebGL folder on an HTTP web server.
:done
pause
