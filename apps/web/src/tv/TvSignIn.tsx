import { useEffect, useRef, useState } from 'react';
import { api, ApiError, isNetworkError, type CurrentUser, type TvPairing } from '../api.ts';
import { paths } from '../router.tsx';
import { SignIn } from '../SignIn.tsx';

type ActivePairing = TvPairing & { expiresAt: number };

export function TvSignIn({ onSignedIn }: { onSignedIn: (user: CurrentUser) => void }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [usingPassword, setUsingPassword] = useState(false);
  const [pairing, setPairing] = useState<ActivePairing | null>(null);
  const [starting, setStarting] = useState(false);
  const [issue, setIssue] = useState('');
  const startRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { controller.abort(); setAvailable(false); }, 8000);
    void api.tvPairingAvailable(controller.signal).then(result => {
      if (!controller.signal.aborted) setAvailable(result);
    }).catch(() => { if (!controller.signal.aborted) setAvailable(false); }).finally(() => clearTimeout(timer));
    return () => { controller.abort(); clearTimeout(timer); startRequest.current?.abort(); };
  }, []);

  useEffect(() => {
    if (pairing === null) return;
    const { deviceCode, expiresAt, pollIntervalSeconds } = pairing;
    const controller = new AbortController();
    let timer: number;
    const interval = pollIntervalSeconds * 1000;
    function schedule(delay: number) {
      timer = window.setTimeout(() => { void check(); }, Math.min(delay, Math.max(0, expiresAt - Date.now())));
    }
    async function check() {
      if (Date.now() >= expiresAt) {
        setPairing(null);
        setIssue('That code expired. Request a new one.');
        return;
      }
      try {
        const result = await api.claimTvPairing(deviceCode, controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === 'signed_in') onSignedIn(result.user);
        else { setIssue(''); schedule(interval); }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isNetworkError(error) || (error instanceof ApiError && error.status === 429)) {
          setIssue('Waiting for VMN to respond…');
          schedule(interval * 2);
        } else {
          setPairing(null);
          setIssue('That code is no longer available. Request a new one or use your password.');
        }
      }
    }
    schedule(interval);
    // Cancel also bounds the lifetime of a fetch if it gets stuck past the code expiry.
    const expiry = window.setTimeout(() => {
      controller.abort();
      clearTimeout(timer);
      setPairing(null);
      setIssue('That code expired. Request a new one.');
    }, Math.max(0, expiresAt - Date.now()));
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(expiry); };
  }, [pairing, onSignedIn]);

  async function start() {
    if (startRequest.current !== null) return;
    const controller = new AbortController();
    startRequest.current = controller;
    setStarting(true);
    setIssue('');
    const timeout = window.setTimeout(() => {
      controller.abort();
      if (startRequest.current === controller) {
        setStarting(false);
        setIssue('Could not get a TV code. Try again or use your password.');
      }
    }, 10_000);
    try {
      const request = await api.startTvPairing(controller.signal);
      if (!controller.signal.aborted) setPairing({ ...request, expiresAt: Date.now() + request.expiresInSeconds * 1000 });
    } catch {
      if (!controller.signal.aborted) setIssue('Could not get a TV code. Try again or use your password.');
    } finally {
      clearTimeout(timeout);
      if (startRequest.current === controller) startRequest.current = null;
      if (!controller.signal.aborted) setStarting(false);
    }
  }

  if (available === null) return <p>Loading sign-in…</p>;
  if (!available || usingPassword) return <>
    <p>VMN reopens your last Workspace while this sign-in is valid.</p>
    <SignIn onSignedIn={onSignedIn} />
    {available && <button onClick={() => setUsingPassword(false)}>Use a TV code instead</button>}
  </>;

  return <section aria-labelledby="tv-sign-in-heading">
    <h2 id="tv-sign-in-heading">Sign in</h2>
    {pairing ? <>
      <p>On your phone or laptop, open <strong className="tv-pair-address">{new URL(paths.tvPairing(), location.origin).href}</strong> and approve this code.</p>
      <p className="tv-pair-code">{pairing.userCode}</p>
      <p role="status">{issue || 'Waiting for approval…'}</p>
      <button onClick={() => { setPairing(null); setIssue(''); }}>Cancel</button>
    </> : <>
      <p>Sign in on your phone or laptop to connect this TV. You can also use your password.</p>
      {issue && <p role="alert">{issue}</p>}
      <div className="tv-controls tv-auth-actions">
        <button onClick={() => { void start(); }} disabled={starting}>{starting ? 'Getting a code…' : 'Get a TV code'}</button>
        <button onClick={() => { startRequest.current?.abort(); startRequest.current = null; setStarting(false); setIssue(''); setUsingPassword(true); }}>Use password</button>
      </div>
    </>}
  </section>;
}
