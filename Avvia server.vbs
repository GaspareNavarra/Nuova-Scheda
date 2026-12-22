' Tiene acceso in background il server (:3000) della nuova scheda: oroscopo e manga.
' Trova da solo la cartella in cui si trova. Serve Node.js 18 o piu' recente.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName) & "\server"
If sh.Run("cmd /c where node", 0, True) <> 0 Then
  MsgBox "Node.js non e' installato: scaricalo da https://nodejs.org (versione LTS), poi riapri questo file.", 48, "Nuova scheda"
  WScript.Quit
End If
Do
  started = Timer
  sh.Run "cmd /c node server.js >> data\server.log 2>&1", 0, True
  If Abs(Timer - started) < 3 Then
    WScript.Sleep 60000
  Else
    WScript.Sleep 10000
  End If
Loop
