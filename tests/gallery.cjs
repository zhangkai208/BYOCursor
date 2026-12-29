const { execFileSync, spawn } = require('node:child_process')
const { join } = require('node:path')
const { mkdirSync } = require('node:fs')
const folder = join(__dirname, '..', 'out', 'controller')
module.exports = function gallery() {
  mkdirSync(folder, { recursive: true })
  const exe = join(folder, 'Gallery.exe')
  execFileSync(
    join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    ['/nologo', '/target:winexe', '/codepage:65001', '/out:' + exe, join(__dirname, 'Gallery.cs')],
    { stdio: 'inherit' },
  )
  return spawn(exe, require.main === module ? [] : ['test'])
}
if (require.main === module) module.exports()
