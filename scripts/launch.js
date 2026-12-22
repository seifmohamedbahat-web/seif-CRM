// The desktop icon runs this file with the script host of Windows (wscript), because node.exe always brings a terminal window with it.
// Here node starts hidden. What it prints goes to .data\seifo.log. This is JScript, so old JavaScript only.
var shell = new ActiveXObject('WScript.Shell'), fso = new ActiveXObject('Scripting.FileSystemObject');
var root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName));

function why() {
  try {
    var f = fso.OpenTextFile(root + '\\.data\\seifo.log', 1), text = f.ReadAll();
    f.Close();
    var lines = text.replace(/[^\x20-\x7e\n]/g, '').replace(/\s+$/, '').split('\n');
    return lines[lines.length - 1];
  } catch (e) { return ''; }
}

shell.CurrentDirectory = root;
var code = 1, note = '';
try { code = shell.Run('"' + WScript.Arguments(0) + '" --import tsx scripts/desktop.mts open hidden' + (WScript.Arguments.length > 1 ? ' quiet' : ''), 0, true); }
catch (e) { note = 'Node.js was not found. Install it from nodejs.org, then run npm run desktop in the project folder.'; }
if (code !== 0) shell.Popup('Seifo CRM could not start.\n\n' + (note || why()) + '\n\nMore details: ' + root + '\\.data\\seifo.log', 0, 'Seifo CRM', 16);
