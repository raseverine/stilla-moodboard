import { useState } from 'react';
import { supabase } from './supabase';

type Mode = 'signin' | 'signup' | 'forgot' | 'link';

const back = () => location.origin + location.pathname;
// The Google button shows only once the provider is set up in Supabase and Google Cloud.
const googleOn = import.meta.env.VITE_GOOGLE_LOGIN === '1';

function frError(m: string) {
  if (/invalid login credentials/i.test(m)) return 'Courriel ou mot de passe incorrect.';
  if (/email not confirmed/i.test(m)) return 'Courriel pas encore confirmé : ouvrir le lien reçu à l’inscription.';
  if (/already registered/i.test(m)) return 'Un compte existe déjà avec ce courriel. Se connecter, ou « Mot de passe oublié ».';
  if (/at least \d+ characters|password should be/i.test(m)) return 'Mot de passe trop court : 8 caractères minimum.';
  if (/rate limit|too many/i.test(m)) return 'Trop de tentatives. Réessayer dans quelques minutes.';
  return m;
}

/** Sign-in by email and password, with account creation, password reset, and the email link as fallback. */
export default function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const [err, setErr] = useState('');

  const go = (m: Mode) => { setMode(m); setErr(''); setSent(''); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const a = supabase!.auth;
    let error: { message: string } | null = null;
    if (mode === 'signin') {
      ({ error } = await a.signInWithPassword({ email, password }));
    } else if (mode === 'signup') {
      if (password.length < 8) error = { message: 'at least 8 characters' };
      else {
        const r = await a.signUp({ email, password, options: { emailRedirectTo: back() } });
        error = r.error;
        // Supabase answers an existing address with a user that has no identities.
        if (!error && r.data.user && r.data.user.identities?.length === 0) error = { message: 'already registered' };
        if (!error && !r.data.session) setSent(`Un courriel de confirmation a été envoyé à ${email}. Ouvrir le lien pour activer le compte.`);
      }
    } else if (mode === 'forgot') {
      ({ error } = await a.resetPasswordForEmail(email, { redirectTo: back() }));
      if (!error) setSent(`Un lien pour choisir un nouveau mot de passe a été envoyé à ${email}.`);
    } else {
      ({ error } = await a.signInWithOtp({ email, options: { emailRedirectTo: back() } }));
      if (!error) setSent(`Un lien de connexion a été envoyé à ${email}. Ouvrir ce courriel sur cet appareil.`);
    }
    if (error) setErr(frError(error.message));
    setBusy(false);
  };

  const google = async () => {
    setBusy(true);
    const { error } = await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back() } });
    if (error) { setErr(frError(error.message)); setBusy(false); }
  };

  const titles: Record<Mode, string> = { signin: 'Se connecter', signup: 'Créer un compte', forgot: 'Mot de passe oublié', link: 'Lien par courriel' };
  const ctas: Record<Mode, string> = { signin: 'Se connecter →', signup: 'Créer le compte →', forgot: 'Recevoir le lien →', link: 'Recevoir un lien →' };
  const needsPassword = mode === 'signin' || mode === 'signup';

  return (
    <div className="page">
      <header className="bar label"><span>Stilla · Studio</span><span>Connexion</span><span /><span /></header>
      <h1 className="title">{titles[mode]}</h1>
      {sent ? (
        <div className="login">
          <p className="body hint">{sent}</p>
          <button className="label login-alt" onClick={() => go('signin')}>← Retour à la connexion</button>
        </div>
      ) : (
        <form className="login" onSubmit={submit}>
          {googleOn && mode === 'signin' && <>
            <button type="button" className="choice cta google" onClick={google} disabled={busy}>Continuer avec Google →</button>
            <p className="label dim2 login-or">ou avec un courriel</p>
          </>}
          <label htmlFor="email" className="label">Courriel</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field choice" />
          {needsPassword && <>
            <label htmlFor="password" className="label login-pw">Mot de passe{mode === 'signup' && ' · 8 caractères minimum'}</label>
            <input id="password" type="password" required minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} className="field choice" />
          </>}
          <button type="submit" className="choice cta" disabled={busy}>{busy ? 'Un instant…' : ctas[mode]}</button>
          {err && <p className="label login-err" role="alert">{err}</p>}
          <nav className="login-links label">
            {mode !== 'signin' && <button type="button" onClick={() => go('signin')}>Se connecter</button>}
            {mode !== 'signup' && <button type="button" onClick={() => go('signup')}>Créer un compte</button>}
            {mode !== 'forgot' && <button type="button" onClick={() => go('forgot')}>Mot de passe oublié</button>}
            {mode !== 'link' && <button type="button" onClick={() => go('link')}>Recevoir un lien par courriel</button>}
          </nav>
        </form>
      )}
    </div>
  );
}

/** Shown after the reset link from « Mot de passe oublié » (also lets a link-only account add a password). */
export function SetPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setErr(frError('at least 8 characters')); return; }
    setBusy(true);
    const { error } = await supabase!.auth.updateUser({ password });
    setBusy(false);
    if (error) setErr(frError(error.message)); else onDone();
  };
  return (
    <div className="page">
      <header className="bar label"><span>Stilla · Studio</span><span>Connexion</span><span /><span /></header>
      <h1 className="title">Nouveau mot de passe</h1>
      <form className="login" onSubmit={submit}>
        <label htmlFor="newpw" className="label">Mot de passe · 8 caractères minimum</label>
        <input id="newpw" type="password" required minLength={8} autoComplete="new-password" autoFocus
          value={password} onChange={(e) => setPassword(e.target.value)} className="field choice" />
        <button type="submit" className="choice cta" disabled={busy}>{busy ? 'Un instant…' : 'Enregistrer →'}</button>
        {err && <p className="label login-err" role="alert">{err}</p>}
      </form>
    </div>
  );
}
