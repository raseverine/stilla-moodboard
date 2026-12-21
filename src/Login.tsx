import { useState } from 'react';
import * as api from './odoo';
import type { User } from './odoo';

type Mode = 'signin' | 'signup' | 'forgot';

const header = <header className="bar label"><span>Stilla · Studio</span><span>Connexion</span><span /><span /></header>;

/** Sign-in with the Stilla account kept in the Biinome ERP, with account creation and password reset. */
export default function Login({ signupOpen, onUser }: { signupOpen: boolean; onUser: (u: User) => void }) {
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const [err, setErr] = useState('');

  const go = (m: Mode) => { setMode(m); setErr(''); setSent(''); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (mode === 'signin') onUser((await api.login(email, password)).user);
      else if (mode === 'signup') onUser((await api.signup(email, password, name)).user);
      else {
        await api.resetPassword(email);
        setSent(`Si un compte existe pour ${email}, un lien pour choisir un nouveau mot de passe vient d’y être envoyé. Revenir ici ensuite pour se connecter.`);
      }
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  };

  const titles: Record<Mode, string> = { signin: 'Se connecter', signup: 'Créer un compte', forgot: 'Mot de passe oublié' };
  const ctas: Record<Mode, string> = { signin: 'Se connecter →', signup: 'Créer le compte →', forgot: 'Recevoir le lien →' };

  return (
    <div className="page">
      {header}
      <h1 className="title">{titles[mode]}</h1>
      {sent ? (
        <div className="login">
          <p className="body hint">{sent}</p>
          <button className="label login-alt" onClick={() => go('signin')}>← Retour à la connexion</button>
        </div>
      ) : (
        <form className="login" onSubmit={submit}>
          {mode === 'signup' && <>
            <label htmlFor="name" className="label">Nom ou studio</label>
            <input id="name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="field choice" />
          </>}
          <label htmlFor="email" className={'label' + (mode === 'signup' ? ' login-pw' : '')}>Courriel</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field choice" />
          {mode !== 'forgot' && <>
            <label htmlFor="password" className="label login-pw">Mot de passe{mode === 'signup' && ' · 8 caractères minimum'}</label>
            <input id="password" type="password" required minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} className="field choice" />
          </>}
          <button type="submit" className="choice cta" disabled={busy}>{busy ? 'Un instant…' : ctas[mode]}</button>
          {err && <p className="label login-err" role="alert">{err}</p>}
          <nav className="login-links label">
            {mode !== 'signin' && <button type="button" onClick={() => go('signin')}>Se connecter</button>}
            {mode !== 'signup' && signupOpen && <button type="button" onClick={() => go('signup')}>Créer un compte</button>}
            {mode !== 'forgot' && <button type="button" onClick={() => go('forgot')}>Mot de passe oublié</button>}
          </nav>
        </form>
      )}
    </div>
  );
}

/** « Mot de passe » on the boards list: change it, with the current one as proof. */
export function SetPassword({ onDone }: { onDone: () => void }) {
  const [old, setOld] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setErr('Mot de passe trop court : 8 caractères minimum.'); return; }
    setBusy(true); setErr('');
    try {
      await api.changePassword(old, password);
      onDone();
    } catch (error) {
      setErr((error as api.ApiError).status === 401 ? 'Mot de passe actuel incorrect.' : (error as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="page">
      {header}
      <h1 className="title">Nouveau mot de passe</h1>
      <form className="login" onSubmit={submit}>
        <label htmlFor="oldpw" className="label">Mot de passe actuel</label>
        <input id="oldpw" type="password" required autoComplete="current-password" autoFocus
          value={old} onChange={(e) => setOld(e.target.value)} className="field choice" />
        <label htmlFor="newpw" className="label login-pw">Nouveau mot de passe · 8 caractères minimum</label>
        <input id="newpw" type="password" required minLength={8} autoComplete="new-password"
          value={password} onChange={(e) => setPassword(e.target.value)} className="field choice" />
        <button type="submit" className="choice cta" disabled={busy}>{busy ? 'Un instant…' : 'Enregistrer →'}</button>
        {err && <p className="label login-err" role="alert">{err}</p>}
        <nav className="login-links label"><a href="#/">← Retour aux boards</a></nav>
      </form>
    </div>
  );
}
