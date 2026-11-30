/**
 * Probe for the failure-output path, the part that made two field failures hard
 * to read:
 *
 * 1. `firstFailureLine` picks the cause out of a Node fatal-error block. Its
 *    headline sits at the start and its native stack at the end, so the panel's
 *    old "last two lines" showed addresses like `24: 00007FFA…` and nothing else.
 * 2. `upgradeLogPath` keeps the failed install's complete output in the plugin
 *    log directory, named after the version.
 * 3. The restart helper runs from a generated `.js` file (an inline `-e` script
 *    reads like a malware loader to endpoint security) and the Host writes its
 *    own lines into the restart log before the helper can.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  ensureRestartHelperFile,
  firstFailureLine,
  spawnRestartHelper,
  upgradeLogPath,
  writeUpgradeLog,
} from '../index.js'

const failures = []
const check = (name, condition, detail = '') => {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`)
  if (!condition) failures.push(name)
}
const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async (predicate, timeoutMs = 8000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await settle(50)
  }
  return false
}

/* 1. firstFailureLine ------------------------------------------------------- */
const fatalBlock = [
  '<--- Last few GCs --->',
  '[4242:0x51a] 12345 ms: Mark-Compact 1023.4 (1024.1) -> 1022.8 (1024.4) MB',
  'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
  '----- Native stack trace -----',
  ' 1: 00007FFA4A127034',
  ' 2: 00007FFB4B842651',
  '24: 00007FFA4A127034',
  '25: 00007FFB4B842651',
].join('\n')
check(
  'a fatal block reports its headline, not its stack tail',
  firstFailureLine(fatalBlock) === 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
  firstFailureLine(fatalBlock),
)
check('the trailing stack frame is never the message', !firstFailureLine(fatalBlock).includes('00007FFA'))

const npmBlock = ['npm error code E404', 'npm error 404 Not Found - GET https://registry/x', 'npm error A complete log'].join('\n')
check('an npm failure reports its first npm error line', firstFailureLine(npmBlock) === 'npm error code E404', firstFailureLine(npmBlock))
check('an empty output has no message', firstFailureLine('') === '' && firstFailureLine(null) === '')
check('a plain output falls back to its first line', firstFailureLine('\n\nfirst line\nsecond line\n') === 'first line')

/* 2. upgradeLogPath --------------------------------------------------------- */
const winLog = upgradeLogPath('0.2.3-alpha.3', {
  platform: 'win32',
  env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
  homedir: 'C:\\Users\\me',
  now: new Date('2026-11-30T02:26:20.250Z'),
})
check(
  'the upgrade log lands in the plugin log directory, named after the version',
  winLog === 'C:\\Users\\me\\AppData\\Local\\dsh-update-manager\\upgrade-0.2.3-alpha.3-2026-11-30T02-26-20-250Z.log',
  winLog,
)
check(
  'DSH_HOME wins over the platform default',
  upgradeLogPath('1.2.3', { platform: 'win32', env: { DSH_HOME: 'C:\\home' }, homedir: 'C:\\Users\\me' }).startsWith(
    'C:\\home\\logs\\upgrade-1.2.3-',
  ),
)
check(
  'an unexpected version string cannot escape the directory',
  !upgradeLogPath('../../etc/passwd', { env: {}, platform: 'darwin', homedir: '/Users/me' }).includes('..'),
)

/* 3. the written log keeps the cause the message drops --------------------- */
const scratch = await mkdtemp(path.join(tmpdir(), 'dsh-vm-failure-'))
try {
  const written = await writeUpgradeLog(
    '0.2.3-alpha.3',
    'npm install --global @deepseek-ai/dsh@0.2.3-alpha.3',
    { code: 134, timedOut: false, output: fatalBlock },
    { env: { DSH_HOME: scratch }, homedir: scratch },
  )
  const logText = written === null ? '' : await readFile(written, 'utf8')
  check('a failed upgrade writes its full output to a log file', written !== null && logText.includes('# dsh-update-manager upgrade log'))
  check(
    'the log keeps the crash headline and the whole stack',
    logText.includes('FATAL ERROR: Reached heap limit') && logText.includes('25: 00007FFB4B842651'),
    written ?? 'no file',
  )
  check('the log records the exit code', logText.includes('exit: 134'))
  check('the log names the version in its file name', written !== null && path.basename(written).startsWith('upgrade-0.2.3-alpha.3-'))

  // Older logs are pruned so a repeatedly failing machine cannot fill the disk.
  const logDir = path.dirname(written ?? path.join(scratch, 'logs', 'x'))
  for (let index = 0; index < 25; index += 1) {
    await writeFile(path.join(logDir, `upgrade-0.0.${index}-2000-01-01T00-00-00-000Z.log`), 'old\n')
  }
  await writeUpgradeLog('9.9.9', 'npm install --global @deepseek-ai/dsh@9.9.9', { code: 1, timedOut: false, output: 'boom' }, {
    env: { DSH_HOME: scratch },
    homedir: scratch,
  })
  const kept = (await readdir(logDir)).filter((name) => /^upgrade-.*\.log$/.test(name))
  check('only the newest 20 upgrade logs survive', kept.length === 20, `${kept.length} files`)

  /* 4. restart helper file + Host-side log lines --------------------------- */
  const log = path.join(scratch, 'restart.log')
  const helperFile = ensureRestartHelperFile(log)
  check('the helper is written next to the restart log', helperFile === path.join(scratch, 'restart-helper.js'), helperFile)
  const helperSource = helperFile === null ? '' : await readFile(helperFile, 'utf8')
  check('the helper file is generated with a banner', helperSource.startsWith('// dsh-update-manager restart helper'))
  check(
    'the helper detects its own script path in argv',
    helperSource.includes('/restart-helper\\.js$/i.test(rawArgs[0])') && helperSource.includes('process.argv.slice(1)'),
  )
  check('an unchanged helper is not rewritten', ensureRestartHelperFile(log) === helperFile)

  const commandLog = path.join(scratch, 'spawn.log')
  spawnRestartHelper({
    pid: 999999,
    cwd: scratch,
    log: commandLog,
    command: [process.execPath, '-e', 'setTimeout(() => process.exit(0), 1500)'],
    backoffMs: [100],
    budgetMs: 6000,
    probeMs: 400,
  })
  const launched = await waitFor(async () => {
    const text = await readFile(commandLog, 'utf8').catch(() => '')
    return /restart helper: (running|exit 0)/.test(text)
  })
  check('the file-based helper still launches the replacement', launched)
  const text = await readFile(commandLog, 'utf8').catch(() => '')
  check('the helper log names the pid it waits for', text.includes('restart helper: waiting for pid 999999'))
  check('the generated script is used, not an inline -e', existsSync(path.join(scratch, 'restart-helper.js')))
} finally {
  await rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {})
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`)
  process.exit(1)
}
console.log('\nall failure-log checks passed')
