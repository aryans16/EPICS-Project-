Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
projectDir = fso.GetParentFolderName(WScript.ScriptFullName)
envPath = fso.BuildPath(projectDir, ".env")

If Not fso.FileExists(envPath) Then
    MsgBox "Jarvis is not configured yet (.env file not found)." & vbCrLf & vbCrLf & "Open a terminal in:" & vbCrLf & projectDir & vbCrLf & vbCrLf & "and run: npm install && npm run setup", vbExclamation, "Jarvis Setup Required"
    WScript.Quit 1
End If

port = ReadEnvValue(envPath, "PORT")
If port = "" Then port = "3000"
remoteMode = LCase(ReadEnvValue(envPath, "REMOTE_MODE"))
cloudflareToken = ReadEnvValue(envPath, "CLOUDFLARE_TUNNEL_TOKEN")

' Register this launcher in the current Windows user's Startup folder.
startupShortcutPath = fso.BuildPath(WshShell.SpecialFolders("Startup"), "Jarvis.lnk")
Set startupShortcut = WshShell.CreateShortcut(startupShortcutPath)
startupShortcut.TargetPath = WScript.ScriptFullName
startupShortcut.WorkingDirectory = projectDir
startupShortcut.Description = "Start Jarvis when Windows signs in"
startupShortcut.WindowStyle = 7
startupShortcut.Save

' Start the backend silently.
WshShell.Run "cmd.exe /c cd /d """ & projectDir & """ && npm start", 0, False

' Give the server time to initialize before starting clients.
WScript.Sleep 5000

' Start the recoverable HTTPS tunnel only when configured for a managed foreground tunnel.
If remoteMode = "localtunnel" Or remoteMode = "tailscale" Or (remoteMode = "cloudflare" And cloudflareToken <> "") Then
    WshShell.Run "cmd.exe /c cd /d """ & projectDir & """ && tunnel-loop.bat", 0, False
End If
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & projectDir & "\jarvis-monitor.ps1""", 0, False

' Launch Jarvis in Edge kiosk mode on the laptop display.
jarvisUrl = "http://127.0.0.1:" & port & "/?wake=1"
edgePath = FindEdgePath()
If edgePath <> "" Then
    WshShell.Run """" & edgePath & """ --kiosk " & jarvisUrl & " --edge-kiosk-type=fullscreen --no-first-run", 1, False
Else
    ' Keep Jarvis usable if Edge is installed outside standard paths or is unavailable.
    WshShell.Run "cmd.exe /c start """" " & jarvisUrl, 0, False
End If

' Start the topmost widget after Edge has finished entering kiosk mode.
WScript.Sleep 3000
WshShell.Run "powershell.exe -STA -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & projectDir & "\jarvis-widget.ps1""", 0, False

Function ReadEnvValue(filePath, keyName)
    On Error Resume Next
    ReadEnvValue = ""
    If Not fso.FileExists(filePath) Then Exit Function
    Set envFile = fso.OpenTextFile(filePath, 1, False)
    prefix = keyName & "="
    Do Until envFile.AtEndOfStream
        line = Trim(envFile.ReadLine)
        If Left(line, Len(prefix)) = prefix Then
            value = Trim(Mid(line, Len(prefix) + 1))
            If Len(value) >= 2 And ((Left(value, 1) = """" And Right(value, 1) = """") Or (Left(value, 1) = "'" And Right(value, 1) = "'")) Then
                value = Mid(value, 2, Len(value) - 2)
            End If
            ReadEnvValue = value
            Exit Do
        End If
    Loop
    envFile.Close
End Function

Function FindEdgePath()
    On Error Resume Next
    candidates = Array( _
        WshShell.ExpandEnvironmentStrings("%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"), _
        WshShell.ExpandEnvironmentStrings("%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"), _
        WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Microsoft\Edge\Application\msedge.exe") _
    )
    For Each candidate In candidates
        If fso.FileExists(candidate) Then
            FindEdgePath = candidate
            Exit Function
        End If
    Next

    registryKeys = Array( _
        "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\", _
        "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\", _
        "HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe\" _
    )
    For Each registryKey In registryKeys
        Err.Clear
        candidate = WshShell.RegRead(registryKey)
        If Err.Number = 0 And fso.FileExists(candidate) Then
            FindEdgePath = candidate
            Exit Function
        End If
    Next
    FindEdgePath = ""
End Function
