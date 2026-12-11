import { ConnectionArt } from './ConnectionArt'
import { version } from '../package.json'
import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open } from '@tauri-apps/plugin-dialog'
import { useModalFocus } from './useModalFocus'

type InstallMode = 'unlock' | 'adb' | 'ssh'
type Operation = 'install' | 'repair' | 'update'
type StepStatus = 'waiting' | 'running' | 'complete' | 'failed' | 'skipped'

interface AdbDevice {
  serial: string
  status: string
  manufacturer: string
  model: string
  product: string
  compatible: boolean
  displayName: string
}

interface DetectionResult {
  detectionId: string
  gateway: string
  adbPath: string | null
  adbDevices: AdbDevice[]
  selectedAdbSerial: string | null
  selectionRequired: boolean
  mode: InstallMode | null
  operation: Operation | null
  services: { web: boolean; agent: boolean; ssh: boolean; adb: boolean }
  connectionSummary: string
  planSummary: string
  ready: boolean
  problems: string[]
  recovery: { id: string; incomplete: boolean } | null
}

interface ProgressEvent {
  kind: 'log' | 'operation' | 'step' | 'confirm' | 'critical'
  message: string
  step: string | null
  status: StepStatus | null
}

interface InstallOutcome {
  result: 'success' | 'dryRun'
  deviceModel: string
  firmware: string
  release: string
  installedRelease: string | null
  source: string
  upToDate: boolean
  title: string
  message: string
  operation: Operation
  dashboardUrl: string | null
  apiUrl: string | null
  sshAddress: string | null
  diagnosticPath: string | null
}

interface InstallerError {
  summary: string
  guidance: string
  details: string
  diagnosticPath: string | null
}

const initialSteps: Record<string, StepStatus> = {
  prepare: 'waiting',
  unlock: 'waiting',
  wait: 'waiting',
  agent: 'waiting',
  ssh: 'waiting',
  dashboard: 'waiting',
  reboot: 'waiting',
}

const stepLabels: Record<string, string> = {
  prepare: 'Verify files',
  unlock: 'Unlock',
  wait: 'Reconnect',
  agent: 'Agent',
  ssh: 'Secure access',
  dashboard: 'Dashboard',
  reboot: 'Reboot',
}

function Icon({ name, size = 20 }: { name: 'router' | 'check' | 'warning' | 'copy' | 'eye' | 'lock' | 'refresh' | 'terminal' | 'close'; size?: number }) {
  const paths = {
    router: <><rect x="3" y="9" width="18" height="9" rx="3"/><path d="M8 9V6m8 3V6M7 14h.01M11 14h.01M15 14h2"/></>,
    check: <path d="m5 12 4 4L19 6" />,
    warning: <><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></>,
    copy: <><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
    eye: <><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
    refresh: <><path d="M20 7v5h-5"/><path d="M18.2 16a8 8 0 1 1 .7-8.7L20 12"/></>,
    terminal: <><path d="m5 7 4 4-4 4m6 1h7"/><rect x="2.5" y="3" width="19" height="18" rx="3"/></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

function normaliseError(value: unknown): InstallerError {
  if (value && typeof value === 'object' && 'summary' in value) return value as InstallerError
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && 'summary' in parsed) return parsed as InstallerError
    } catch {
      // Tauri may return a plain error string.
    }
    return { summary: 'The operation could not be completed', guidance: 'Copy the log and try detection again.', details: value, diagnosticPath: null }
  }
  return { summary: 'The operation could not be completed', guidance: 'Copy the log and try detection again.', details: String(value), diagnosticPath: null }
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const input = document.createElement('textarea')
    input.value = value
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.appendChild(input)
    input.select()
    document.execCommand('copy')
    input.remove()
  }
}

function App() {
  const [gateway, setGateway] = useState('192.168.0.1')
  const [routerPassword, setRouterPassword] = useState('')
  const [backupSuffix, setBackupSuffix] = useState('')
  const [agentPassword, setAgentPassword] = useState('')
  const [agentPasswordConfirmation, setAgentPasswordConfirmation] = useState('')
  const [agentPin, setAgentPin] = useState('')
  const [showCredentials, setShowCredentials] = useState(false)
  const [passwordAction, setPasswordAction] = useState<'keep' | 'replace'>('replace')
  const [pinAction, setPinAction] = useState<'keep' | 'set' | 'remove'>('remove')
  const [reviewedUnknown, setReviewedUnknown] = useState(false)
  const [applying, setApplying] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<InstallOutcome | null>(null)
  const [critical, setCritical] = useState(false)
  const [closeNotice, setCloseNotice] = useState(false)
  const [bundlePath, setBundlePath] = useState('')
  const [rebootAfter, setRebootAfter] = useState(true)
  const [diagnosticMode, setDiagnosticMode] = useState(false)
  const [detection, setDetection] = useState<DetectionResult | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [running, setRunning] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const [activeOperation, setActiveOperation] = useState('Ready to inspect the modem')
  const [steps, setSteps] = useState<Record<string, StepStatus>>(initialSteps)
  const [logs, setLogs] = useState<string[]>([])
  const [confirmRecovery, setConfirmRecovery] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [outcome, setOutcome] = useState<InstallOutcome | null>(null)
  const [error, setError] = useState<InstallerError | null>(null)
  const [copied, setCopied] = useState(false)
  const logRef = useRef<HTMLPreElement>(null)
  const initialised = useRef(false)
  const detectionGeneration = useRef(0)

  useEffect(() => {
    let disposed = false
    const disposers: (() => void)[] = []
    const register = async () => {
      const offProgress = await listen<ProgressEvent>('installer-progress', ({ payload }) => {
        if (payload.kind === 'log') setLogs((current) => [...current.slice(-1999), payload.message])
        if (payload.kind === 'operation') setActiveOperation(payload.message)
        if (payload.kind === 'confirm') setConfirming(true)
        if (payload.kind === 'critical') setCritical(true)
        if (payload.step && payload.status) {
          setSteps((current) => ({ ...current, [payload.step!]: payload.status! }))
          if (payload.message) setActiveOperation(payload.message)
        }
      })
      if (disposed) offProgress(); else disposers.push(offProgress)
      const offClose = await listen('installer-close-blocked', () => setCloseNotice(true))
      if (disposed) offClose(); else disposers.push(offClose)
    }
    void register()
    return () => { disposed = true; disposers.forEach((dispose) => dispose()) }
  }, [])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [logs])

  useEffect(() => {
    if (initialised.current) return
    initialised.current = true
    const generation = detectionGeneration.current
    void invoke<boolean>('startup_mode').then((diagnostic) => {
      if (generation !== detectionGeneration.current) return
      if (diagnostic) return invoke('finish_startup_check', { frontendReady: Boolean(document.querySelector('.app-shell h1')) })
      return detectDevice()
    }).catch((reason) => setError(normaliseError(reason)))
  }, [])

  const compatibleDevices = detection?.adbDevices.filter((device) => device.compatible) ?? []
  const isLocked = detection?.mode === 'unlock'
  const isAdb = detection?.mode === 'adb'
  const canRebootAfter = isAdb || isLocked
  const operation = preview?.upToDate ? 'repair' : detection?.operation
  const operationLabel = operation ? operation[0].toUpperCase() + operation.slice(1) : 'Continue'
  const unknown = Boolean(preview && !preview.installedRelease && detection?.operation !== 'install')
  const ready = detection?.ready
  const checked = Boolean(preview)
  const stepIndex = outcome ? 3 : applying || checked ? 2 : ready ? 1 : 0
  useEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0
  }, [checked, ready, running])
  const credentialsMatch = passwordAction === 'keep' || agentPassword === agentPasswordConfirmation
  const pinValid = pinAction !== 'set' || /^\d{6}$/.test(agentPin)
  const formValid = Boolean(
    detection?.ready
    && (passwordAction === 'keep' || agentPassword)
    && credentialsMatch
    && pinValid
    && (!isLocked || (routerPassword && backupSuffix)),
  )
  const visibleSteps = useMemo(
    () => Object.keys(stepLabels).filter((step) => (step !== 'reboot' || (canRebootAfter && rebootAfter)) && (!['unlock', 'wait'].includes(step) || isLocked)),
    [canRebootAfter, rebootAfter, isLocked],
  )
  const logText = logs.join('\n')

  function clearInputs() {
    setRouterPassword('')
    setBackupSuffix('')
    setAgentPassword('')
    setAgentPasswordConfirmation('')
    setAgentPin('')
    setShowCredentials(false)
    setReviewedUnknown(false)
    setPreview(null)
    setBundlePath('')
    setDiagnosticMode(false)
    setRebootAfter(true)
  }

  async function chooseBundle() {
    const generation = detectionGeneration.current
    try {
      const path = await open({ directory: true, multiple: false, title: 'Choose a verified offline bundle' })
      if (typeof path === 'string' && generation === detectionGeneration.current) setBundlePath(path)
    } catch (reason) {
      setError(normaliseError(reason))
    }
  }

  async function detectDevice(adbSerial?: string) {
    if (running) return
    const generation = ++detectionGeneration.current
    clearInputs()
    setSteps(initialSteps)
    setShowLog(false)
    setLogs([])
    setDetecting(true)
    setDetection(null)
    setError(null)
    setActiveOperation('Inspecting network services and connected USB devices…')
    try {
      const result = await invoke<DetectionResult>('detect_device', {
        request: { gateway: gateway.trim() || '192.168.0.1', adbSerial: adbSerial ?? null },
      })
      if (generation !== detectionGeneration.current) return
      setDetection(result)
      setPasswordAction(result.operation === 'install' ? 'replace' : 'keep')
      setPinAction(result.operation === 'install' ? 'remove' : 'keep')
      setActiveOperation(result.ready ? 'Detection complete — review the plan below' : 'Detection needs attention')
    } catch (reason) {
      if (generation !== detectionGeneration.current) return
      setError(normaliseError(reason))
      setActiveOperation('Detection could not be completed')
    } finally {
      if (generation === detectionGeneration.current) setDetecting(false)
    }
  }

  function changeGateway(value: string) {
    detectionGeneration.current += 1
    setDetecting(false)
    clearInputs()
    setGateway(value)
    setDetection(null)
    setActiveOperation('Device address changed — detect again to create a new plan')
    void invoke('invalidate_detection').catch(() => undefined)
  }

  function validateBeforeRun() {
    if (isLocked && (!routerPassword || !backupSuffix)) return 'Enter the router admin password and backup-key suffix.'
    if (passwordAction === 'replace' && !agentPassword) return 'Choose a dashboard password.'
    if (!credentialsMatch) return 'Confirm the dashboard password.'
    if (!pinValid) return 'Enter six digits for the PIN.'
    return null
  }

  async function confirmUnlock(accepted: boolean) {
    try {
      await invoke('confirm_unlock', { accepted })
      setConfirming(false)
      if (accepted) setCritical(true)
    } catch (reason) { setError(normaliseError(reason)) }
  }

  useModalFocus(Boolean(confirmRecovery || confirming || outcome || error), () => {
    if (confirmRecovery) setConfirmRecovery(false)
    else if (confirming) void confirmUnlock(false)
    else if (error) setError(null)
    else setOutcome(null)
  })

  async function recoverDevice() {
    if (!detection?.recovery) return
    setConfirmRecovery(false); setRunning(true); setCritical(true)
    setActiveOperation('Restoring the previous installation…')
    try {
      await invoke('recover_device', { detectionId: detection.detectionId, transactionId: detection.recovery.id })
      setActiveOperation('Recovery completed. Detect the modem again to continue.')
      setLogs(current => [...current, 'Recovery completed. Detect the modem again to continue.'])
      setDetection(null); clearInputs()
    } catch (reason) { setError(normaliseError(reason)) }
    finally { setRunning(false); setCritical(false) }
  }

  async function executeRun(dryRun: boolean) {
    if (!detection || !detection.mode || !detection.operation || running || detecting) return
    const issue = validateBeforeRun()
    if (issue) { setError({ summary: 'Check your settings', guidance: issue, details: '', diagnosticPath: null }); return }
    if (!formValid || (!dryRun && (!checked || (unknown && !reviewedUnknown)))) return
    detectionGeneration.current += 1
    setApplying(!dryRun)
    setShowCredentials(false)
    const request = {
      detectionId: detection.detectionId,
      gateway: gateway.trim(),
      adbSerial: detection.selectedAdbSerial,
      routerPassword: isLocked ? routerPassword : '',
      backupSuffix: isLocked ? backupSuffix : '',
      agentPassword: passwordAction === 'replace' ? agentPassword : '',
      agentPasswordConfirmation: passwordAction === 'replace' ? agentPasswordConfirmation : '',
      agentPin: pinAction === 'set' ? agentPin : '',
      passwordAction, pinAction, dryRun,
      rebootAfter: canRebootAfter ? rebootAfter : false,
      diagnosticMode,
      bundlePath: bundlePath.trim() || null,
    }
    setConfirming(false)
    setOutcome(null)
    setError(null)
    setLogs([])
    setSteps(initialSteps)
    setRunning(true)
    setReviewedUnknown(false)
    setShowLog(false)
    setCritical(false)
    setCloseNotice(false)
    setActiveOperation(`Starting ${operationLabel.toLowerCase()}…`)
    try {
      const result = await invoke<InstallOutcome>('run_install', { request })
      if (dryRun) setPreview(result)
      else setOutcome(result)
      setActiveOperation(result.result === 'dryRun' ? 'Dry run completed — no device changes' : `${operationLabel} completed successfully`)
    } catch (reason) {
      const failure = normaliseError(reason)
      setError(failure)
      setActiveOperation(failure.summary)
      setSteps((current) => {
        const active = Object.entries(current).find(([, status]) => status === 'running')?.[0]
        return active ? { ...current, [active]: 'failed' } : current
      })
    } finally {
      setRunning(false)
      setCritical(false)
      setConfirming(false)
      setApplying(false)
      if (!dryRun) { setDetection(null); clearInputs() }
    }
  }

  const connectionDetails = outcome
    ? [
        outcome.dashboardUrl && `Dashboard: ${outcome.dashboardUrl}`,
        outcome.apiUrl && `Agent API: ${outcome.apiUrl}`,
        outcome.sshAddress && `SSH: ${outcome.sshAddress}`,
      ].filter(Boolean).join('\n')
    : ''

  async function copyWithFeedback(value: string) {
    await copyText(value)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand-mark"><Icon name="router" size={22} /></div>
        <div>
          <h1>Open U60 Pro Installer</h1>
          <p className="subtitle">MU5250 · v{version}</p>
        </div>
        <ol className="journey" aria-label="Installation stages">
          {['Connect', 'Settings', 'Review', 'Finish'].map((name, index) =>
            <li key={name} aria-current={stepIndex === index ? 'step' : undefined} className={index < stepIndex ? 'passed' : ''}>
              <span>{index < stepIndex ? <Icon name="check" size={14} /> : index + 1}</span>{name}
            </li>)}
        </ol>
      </header>

      <div className="content-grid">
        <section className="panel device-panel" aria-label="Connection">
          <ConnectionArt usb={canRebootAfter || !ready} />
          <div className="section-heading">
            <h2>Modem connection</h2>
            <button className="secondary-button" onClick={() => void detectDevice()} disabled={detecting || running}>
              <Icon name="refresh" size={14} /> {detection && !ready ? 'Detect again' : 'Detect'}
            </button>
          </div>
          <label className="field">
            <span>Device address</span>
            <input value={gateway} onChange={(event) => changeGateway(event.target.value)} disabled={running} placeholder="192.168.0.1" spellCheck={false} />
          </label>
          {compatibleDevices.length > 1 && (
            <label className="field">
              <span>Connected modem</span>
              <select
                value={detection?.selectedAdbSerial ?? ''}
                onChange={(event) => void detectDevice(event.target.value || undefined)}
                disabled={running || detecting}
              >
                <option value="">Choose a modem…</option>
                {compatibleDevices.map((device) => <option key={device.serial} value={device.serial}>{device.displayName}</option>)}
              </select>
            </label>
          )}


          {detection ? (
            <div className={`device-summary ${ready ? 'ready' : 'attention'}`}>
              <div className="summary-icon"><Icon name={ready ? 'check' : 'warning'} /></div>
              <div>
                <span className="summary-label">{ready ? 'Connected' : 'Needs attention'}</span>
                <strong>{detection.connectionSummary}</strong>
              </div>
            </div>
          ) : <p role="status" className="hint">{detecting ? 'Looking for your modem…' : 'Select Detect after connecting your modem.'}</p>}
          <ul className="connection-tips">
            <li>Stay connected to the modem network.</li>
            {(canRebootAfter || !ready) && <li>For setup, join its Wi-Fi and plug in a USB data cable. On Windows, check the modem USB driver.</li>}
            {ready && !canRebootAfter && <li>Keep this computer on Wi-Fi or USB tethering while the software restarts.</li>}
          </ul>
          {detection && (
            <details className="advanced-options"><summary>Connection details</summary>
              <div className="service-row" aria-label="Detected services">
                {Object.entries(detection.services).map(([name, up]) => (
                  <span className={`service-chip ${up ? 'up' : ''}`} key={name}><i />{name.toUpperCase()} {up ? 'available' : 'offline'}</span>
                ))}
              </div>
              <p className="hint">{detection.planSummary}</p>
            </details>
          )}
        </section>

        <section className="panel setup-panel" ref={panelRef} aria-label="Installation plan">
          {running ? <>
            <p className="section-kicker">IN PROGRESS</p>
            <h2>{detection?.recovery ? 'Checking recovery' : applying ? 'Applying your changes' : 'Checking your modem'}</h2>
            <p className="hint">{activeOperation}</p>
            {canRebootAfter && applying && <p className="safety-note">Leave USB connected and rejoin the modem Wi-Fi after it restarts. Reconnection can take a few minutes.</p>}
          </> : !ready ? <>
            <p className="section-kicker">GET CONNECTED</p>
            <h2>{detecting ? 'Checking connections…' : detection?.recovery ? 'Recovery required' : 'Connect your MU5250'}</h2>
          {detection?.recovery && <div className="safety-note"><strong>An interrupted installation was found</strong><p>{detection.recovery.incomplete ? 'Snapshot preparation stopped before activation. Clear the incomplete preparation before checking again.' : 'Restore the saved installation before making further changes.'}</p><button className="secondary-button" disabled={running} onClick={() => setConfirmRecovery(true)}>{detection.recovery.incomplete ? 'Review incomplete preparation' : 'Restore previous installation'}</button></div>}

            {!detection?.recovery && <>
              <p className="hint">Turn on the modem and join its network. Use a cable that carries data for a first installation. Check the device address, then select Detect.</p>
              {!!detection?.problems.length && <div className="problem-list" role="alert">
                {detection.problems.map(problem => <p key={problem}><Icon name="warning" size={16}/>{problem}</p>)}
              </div>}
              <p className="hint">A first installation needs the router admin password and a backup-key suffix for your firmware. You’ll choose a separate dashboard password.</p>
            </>}
          </> : preview ? <>
            <p className="section-kicker">REVIEW CHANGES</p>
            <h2>{preview.upToDate ? 'Up to date · Repair available' : `${operationLabel} Open U60 Pro`}</h2>
            <dl className="review">
              <dt>Modem</dt><dd>{preview.deviceModel}</dd>
              <dt>Firmware</dt><dd>{preview.firmware}</dd>
              <dt>Software</dt><dd>{preview.installedRelease ?? (unknown ? 'Unknown' : 'New installation')} → <strong>{preview.release}</strong></dd>
              <dt>Files</dt><dd>{preview.source}</dd>
              <dt>Sign-in</dt><dd>{passwordAction === 'keep' ? 'Keep password' : 'New password'} · {pinAction === 'keep' ? 'Keep PIN setting' : pinAction === 'set' ? 'New PIN' : operation === 'install' ? 'No PIN' : 'Remove PIN'}</dd>
            </dl>
            <p className="hint">This will install the agent, eSIM helper and dashboard, configure key-only SSH and disable automatic modem firmware updates. Dashboard access may pause while services restart.</p>
            {isLocked && <p className="safety-note">Backup checked. You’ll confirm the restore separately. The first reboot takes about 60–90 seconds. USB, shell and storage checks follow reconnection.</p>}
            {canRebootAfter && <p className="hint">{rebootAfter ? 'A final reboot restores USB tethering. Keep the cable connected until verification finishes.' : 'Reboot manually after installation to restore USB tethering.'}</p>}
            {diagnosticMode && <p className="safety-note">Diagnostic mode retains temporary files that may contain sensitive settings.</p>}
            {unknown && <label className="check-option safety-note acknowledge"><input type="checkbox" checked={reviewedUnknown} onChange={event => setReviewedUnknown(event.target.checked)}/><span>I checked the target version. The installed version is unknown and could be newer.</span></label>}
          </> : <>
          <div className="section-heading">
            <h2>{operation === 'install' ? 'Set up your dashboard' : `${operationLabel} your software`}</h2>
            {(isLocked || passwordAction === 'replace' || pinAction === 'set') && <button className="text-button" type="button" onClick={() => setShowCredentials(value => !value)}>
              <Icon name="eye" size={15} /> {showCredentials ? 'Hide' : 'Show'} credentials
            </button>}
          </div>
          {!!detection.problems.length && <div className="problem-list">{detection.problems.map(problem => <p key={problem}>{problem}</p>)}</div>}
          {isLocked && <p className="hint">Use the admin password for the stock modem page. The suffix is the firmware-specific part of its backup key. <button className="text-button" onClick={() => void invoke('open_help').catch(reason => setError(normaliseError(reason)))}>Where to find the suffix ↗</button></p>}
          {isLocked && (
            <div className="mode-fields">
              <label className="field">
                <span>Router admin password</span>
                <input type={showCredentials ? 'text' : 'password'} value={routerPassword} onChange={(event) => setRouterPassword(event.target.value)} disabled={running} autoComplete="off" />
              </label>
              <label className="field">
                <span>Backup-key suffix</span>
                <input type={showCredentials ? 'text' : 'password'} aria-label="Backup-key suffix" value={backupSuffix} onChange={(event) => setBackupSuffix(event.target.value)} disabled={running} autoComplete="off" />
              </label>
            </div>
          )}

          <p className="hint">{operation === 'install' ? 'Choose a separate password for the new dashboard. A six-digit PIN is optional.' : 'Your dashboard password and PIN stay the same unless you change them here.'}</p>
          {detection?.operation !== 'install' && <label className="field">
            <span>Dashboard password setting</span>
            <select aria-label="Password action" value={passwordAction} disabled={running} onChange={(event) => { setAgentPassword(''); setAgentPasswordConfirmation(''); setShowCredentials(false); setPasswordAction(event.target.value as 'keep' | 'replace') }}>
              <option value="keep">Keep existing password</option><option value="replace">Change password</option>
            </select>
          </label>}
          {passwordAction === 'replace' && <div className="two-column-fields">
            <label className="field"><span>Dashboard password</span><input type={showCredentials ? 'text' : 'password'} value={agentPassword} onChange={(event) => setAgentPassword(event.target.value)} disabled={running} autoComplete="new-password" /></label>
            <label className={`field ${!credentialsMatch ? 'invalid' : ''}`}><span>Confirm dashboard password</span><input type={showCredentials ? 'text' : 'password'} aria-label="Confirm dashboard password" value={agentPasswordConfirmation} onChange={(event) => setAgentPasswordConfirmation(event.target.value)} disabled={running} autoComplete="new-password" />{!credentialsMatch && <small>Passwords do not match.</small>}</label>
          </div>}
          <label className="field"><span>Dashboard PIN</span>
            <select aria-label="PIN action" value={pinAction} disabled={running} onChange={(event) => { setAgentPin(''); setShowCredentials(false); setPinAction(event.target.value as 'keep' | 'set' | 'remove') }}>
              {detection?.operation !== 'install' && <option value="keep">Keep existing PIN setting</option>}
              <option value="remove">{detection?.operation === 'install' ? 'No PIN' : 'Remove PIN'}</option><option value="set">Set a six-digit PIN</option>
            </select>
          </label>
          {pinAction === 'set' && <label className={`field pin-field ${!pinValid ? 'invalid' : ''}`}><span>New PIN</span><input type={showCredentials ? 'text' : 'password'} inputMode="numeric" maxLength={6} value={agentPin} onChange={(event) => setAgentPin(event.target.value)} disabled={running} />{!pinValid && <small>Use exactly six digits.</small>}</label>}

          <div className="option-list">
            {canRebootAfter && (
              <label className="check-option">
                <input type="checkbox" checked={rebootAfter} onChange={(event) => setRebootAfter(event.target.checked)} disabled={running} />
                <span><strong>Reboot when finished</strong><small>Restores normal USB tethering after the ADB installation.</small></span>
              </label>
            )}
            <details className="advanced-options">
              <summary>Offline bundle and diagnostics</summary>
              <div className="field">
                <label htmlFor="bundle">Offline bundle directory</label>
                <input id="bundle" value={bundlePath} onChange={(event) => setBundlePath(event.target.value)} disabled={running} placeholder="Use cached files or download" />
                <button className="secondary-button" disabled={running} onClick={() => void chooseBundle()}>Browse…</button>
                <small>Verified downloads are reused automatically. Choose a folder to use a separate offline bundle.</small>
              </div>
              <label className="check-option">
                <input type="checkbox" checked={diagnosticMode} onChange={(event) => setDiagnosticMode(event.target.checked)} disabled={running} />
                <span><strong>Keep temporary files</strong><small>Retains downloads and decrypted backup data for troubleshooting. These files may contain sensitive configuration.</small></span>
              </label>
            </details>
          </div>
          {!canRebootAfter && <div className="check-guide">
            <strong>What happens next?</strong>
            <p>Check device verifies the modem, available space and software files. You’ll see the version and changes before installation begins.</p>
            <p>Use the computer that set up this modem so the installer can find its SSH key.</p>
          </div>}
          </>}
        </section>
      </div>

      {(running || logs.length > 0) && <section className={`panel progress-panel ${running || detecting ? 'active' : ''}`}>
        {(running || detecting) && <div className="progress-track" aria-hidden="true"><span /></div>}
        {running && <ol className="steps">
          {visibleSteps.map((step) => (
            <li className={steps[step]} key={step}>
              <span className="step-marker">{steps[step] === 'complete' ? <Icon name="check" size={13} /> : steps[step] === 'failed' ? '!' : steps[step] === 'skipped' ? '–' : ''}</span>
              <span>{stepLabels[step]}</span>
            </li>
          ))}
        </ol>}
        <div className="progress-footer">
          <div className="progress-status" aria-live="polite">
            {(running || detecting) && <span className="spinner" aria-hidden="true" />}
            <span>{activeOperation}</span>
          </div>
          <button className="text-button" type="button" onClick={() => setShowLog((value) => !value)}>
            <Icon name="terminal" size={14} /> {showLog ? 'Hide log' : 'View log'}
          </button>
        </div>
        {showLog && (
          <div className="log-wrap">
            <pre className="log" ref={logRef}>{logs.length ? logText : 'Detailed progress and diagnostic messages will appear here.'}</pre>
            <button className="text-button copy-log" disabled={!logs.length} onClick={() => void copyWithFeedback(logText)}>
              <Icon name="copy" size={13} /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </section>}

      <footer className="action-bar">
        <div className="action-note" aria-live="polite">
          <Icon name={running && critical ? 'warning' : 'lock'} size={16} />
          {running ? (closeNotice || critical ? 'Keep this window open and your modem connected.' : 'You can stop before changes begin.')
            : !ready ? 'Check your connection before continuing.'
            : checked ? 'Continuing applies changes to this modem.'
            : validateBeforeRun() ?? 'Check files and compatibility without installing.'}
        </div>
        {running && !critical && <button className="secondary-button" onClick={() => void invoke('stop_operation').catch(reason => setError(normaliseError(reason)))}>Stop after current check</button>}
        {!running && checked && <button className="secondary-button" onClick={() => { setReviewedUnknown(false); setPreview(null) }}>Edit settings</button>}
        <button className="primary-button" aria-disabled={running || undefined} disabled={!formValid || detecting || (unknown && !reviewedUnknown)} onClick={() => void executeRun(!checked)}>
          {running ? 'Working…' : checked ? operationLabel : 'Check device'}
        </button>
      </footer>

      {confirmRecovery && <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="recovery-title"><h2 id="recovery-title">{detection?.recovery?.incomplete ? 'Clear incomplete preparation?' : 'Restore the previous installation?'}</h2><p>The installer will verify the same modem and recovery record before proceeding. Keep the modem connected until recovery finishes. Retained recovery snapshots will be kept.</p><div className="modal-actions"><button className="secondary-button" onClick={() => setConfirmRecovery(false)}>Go back</button><button className="primary-button" onClick={() => void recoverDevice()}>Recover and verify</button></div></section></div>}
      {confirming && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <div className="modal-icon warning"><Icon name="warning" size={28} /></div>
            <h2 id="confirm-title">Ready to unlock and reboot?</h2>
            <p>The installer will upload the verified patched backup and ask the modem to restore it. The modem will be offline for roughly 60–90 seconds.</p>
            <div className="safety-note"><strong>Safety check complete</strong><span>The restore cannot be interrupted from this app once it begins.</span></div>
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => void confirmUnlock(false)}>Go back</button>
              <button className="primary-button" onClick={() => void confirmUnlock(true)}>Unlock and continue</button>
            </div>
          </section>
        </div>
      )}

      {outcome && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title">
            <button className="modal-close" aria-label="Close" onClick={() => setOutcome(null)}><Icon name="close" /></button>
            <div className={`modal-icon ${outcome.result === 'success' ? 'success' : 'dry'}`}><Icon name="check" size={30} /></div>
            <p className="section-kicker">{outcome.result === 'dryRun' ? 'SAFE PREVIEW' : 'ALL DONE'}</p>
            <h2 id="result-title">{outcome.title}</h2>
            <p>{outcome.message}</p>
            {outcome.result === 'success' && (
              <details className="technical-details"><summary>Dashboard, API and SSH details</summary>
              <div className="connection-details">
                <div><span>Dashboard</span><code>{outcome.dashboardUrl}</code></div>
                <div><span>Agent API</span><code>{outcome.apiUrl}</code></div>
                <div><span>SSH</span><code>{outcome.sshAddress}</code></div>
              </div></details>
            )}
            {outcome.diagnosticPath && <p className="diagnostic-path">Diagnostic files retained at <code>{outcome.diagnosticPath}</code></p>}
            <div className="modal-actions">
              {outcome.result === 'success' && <button className="primary-button" onClick={() => void invoke('open_dashboard').catch(reason => { setOutcome(null); setError(normaliseError(reason)) })}>Open dashboard</button>}
              {outcome.result === 'success' && <button className="secondary-button" onClick={() => void copyWithFeedback(connectionDetails)}><Icon name="copy" size={17} /> {copied ? 'Copied' : 'Copy connection details'}</button>}
              <button className="secondary-button" onClick={() => setOutcome(null)}>Done</button>
            </div>
          </section>
        </div>
      )}

      {error && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal error-modal" role="alertdialog" aria-modal="true" aria-labelledby="error-title">
            <button className="modal-close" aria-label="Close" onClick={() => setError(null)}><Icon name="close" /></button>
            <div className="modal-icon error"><Icon name="warning" size={28} /></div>
            <p className="section-kicker">NEEDS ATTENTION</p>
            <h2 id="error-title">{error.summary}</h2>
            <p>{error.guidance}</p>
            {error.diagnosticPath && <p className="diagnostic-path">Diagnostic files retained at <code>{error.diagnosticPath}</code></p>}
            <details className="technical-details">
              <summary>Technical details</summary>
              <pre>{error.details}</pre>
            </details>
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => void copyWithFeedback(`${logText}\n\n${error.details}`.trim())}><Icon name="copy" size={17} /> {copied ? 'Copied' : 'Copy log'}</button>
              <button className="secondary-button" onClick={() => setError(null)}>Close</button>
              {!running && <button className="primary-button" onClick={() => { setError(null); if (ready) void executeRun(true); else void detectDevice() }}>{ready ? 'Retry check' : 'Detect again'}</button>}
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

export default App
