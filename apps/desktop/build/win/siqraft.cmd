@echo off
rem Siqraft CLI launcher for the packaged Windows application (W02).
rem
rem Electron behaves like plain Node when ELECTRON_RUN_AS_NODE is set, so the
rem packaged `siqraft` runs the same CLI code as `packages/cli`:
rem   <resources>\bin\siqraft.cmd mcp --live <endpoint> --token <token>
rem
rem AgentManager starts the live MCP server through `cmd.exe /c`, because
rem `cmd.exe` cannot execute a `.cmd` file without that switch.
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\Siqraft.exe" "%~dp0..\app.asar\node_modules\@siqraft\cli\dist\main.js" %*
exit /b %ERRORLEVEL%
