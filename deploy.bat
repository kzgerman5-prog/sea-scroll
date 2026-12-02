@echo off
title Sea Scroll - put it online
cd /d "%~dp0"
echo.
echo === Sea Scroll: put it online with Vercel (free) ===
echo.
echo Step 1 of 3: getting packages ready
call npm install
if errorlevel 1 goto :fail
echo.
echo Step 2 of 3: log in to Vercel. A browser page opens - sign in (Continue with Google is fine) and approve.
call npx vercel login
if errorlevel 1 goto :fail
echo.
echo Step 3 of 3: uploading. If it asks questions, just press Enter each time.
call npx vercel --prod --yes --build-env VITE_SUPABASE_URL=https://hmsvmmcfyktxjbpslvfe.supabase.co --build-env VITE_SUPABASE_ANON_KEY=sb_publishable_ewiIg3W4oFAKEmTcUBxlJQ_ti0EVitP
if errorlevel 1 goto :fail
echo.
echo DONE. Look above for a line starting with https:// and ending in .vercel.app
echo Send that link to Claude.
echo.
pause
exit /b 0

:fail
echo.
echo Something went wrong. Take a screenshot of this window and send it to Claude.
pause
exit /b 1
