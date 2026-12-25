' Avvia in background il server della nuova scheda (http://localhost:3000): oroscopo e manga.
' Per farlo partire all'accesso a Windows, copialo nella cartella Esecuzione automatica (Win+R, shell:startup).
' Usa la cartella in cui si trova questo file, quindi funziona anche se sposti il progetto.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run """C:\Program Files\nodejs\node.exe"" server.js", 0, False
