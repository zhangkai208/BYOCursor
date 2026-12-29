// Build with the Windows .NET Framework compiler, no SDK or NuGet download.
const { execFileSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
if (process.platform !== 'win32') throw Error('Windows required')
const framework = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
const output = join(__dirname, '..', 'out', 'controller')
mkdirSync(output, { recursive: true })
execFileSync(
  join(framework, 'csc.exe'),
  [
    '/nologo',
    '/target:exe',
    '/optimize+',
    '/warnaserror+',
    ...['WindowsBase', 'UIAutomationClient', 'UIAutomationTypes'].map(
      (name) => '/reference:' + join(framework, 'WPF', name + '.dll'),
    ),
    '/out:' + join(output, 'NotepadController.exe'),
    join(__dirname, 'NotepadController.cs'),
  ],
  { stdio: 'inherit', windowsHide: true },
)
