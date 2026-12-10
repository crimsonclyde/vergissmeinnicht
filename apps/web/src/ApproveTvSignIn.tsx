import { useState, type FormEvent } from 'react';
import { api, ApiError, messageFor, type CurrentUser } from './api.ts';
import { t } from './i18n/index.ts';

export function ApproveTvSignIn({ user }: { user: CurrentUser }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState('');

  async function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = code.toUpperCase().replace(/[\s-]/gu, '');
    if (!/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/u.test(raw)) {
      setError(t('tvPairing.invalid'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.approveTvPairing(`${raw.slice(0, 4)}-${raw.slice(4)}`);
      setCode('');
      setApproved(true);
    } catch (caught) {
      setError(caught instanceof ApiError && caught.status === 404 ? t('tvPairing.invalid') : messageFor(caught));
    } finally { setBusy(false); }
  }

  return <section aria-labelledby="tv-pairing-title">
    <h2 id="tv-pairing-title">{t('tvPairing.title')}</h2>
    {approved ? <p role="status">{t('tvPairing.approved')}</p> : <form onSubmit={approve}>
      <p>{t('tvPairing.account', { name: user.displayName, email: user.email })}</p>
      <p>{t('tvPairing.warning')}</p>
      <p><label>{t('tvPairing.code')}<br />
        <input value={code} onChange={(event) => setCode(event.target.value)} required maxLength={9}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} />
      </label></p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{t('tvPairing.approve')}</button>
    </form>}
  </section>;
}
