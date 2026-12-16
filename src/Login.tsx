import { useState } from 'react';
import { supabase } from './supabase';

/** Sign-in with a Google account, or without password: the photographer gets a link by email. */
export default function Login() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending');
    const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) { setState('error'); setMsg(error.message); } else setState('sent');
  };
  const google = async () => {
    setState('sending');
    const { error } = await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) { setState('error'); setMsg(error.message); }
  };
  return (
    <div className="page">
      <header className="bar label"><span>Stilla · Studio</span><span>Connexion</span><span /><span /></header>
      <h1 className="title">Se connecter</h1>
      {state === 'sent' ? (
        <p className="body hint">Un lien de connexion a été envoyé à {email}. Ouvrir ce courriel sur cet appareil.</p>
      ) : (
        <form className="login" onSubmit={send}>
          <button type="button" className="choice cta google" onClick={google} disabled={state === 'sending'}>Continuer avec Google →</button>
          <p className="label dim2 login-or">ou recevoir un lien par courriel</p>
          <label htmlFor="email" className="label">Courriel</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field choice" />
          <button type="submit" className="choice cta" disabled={state === 'sending'}>{state === 'sending' ? 'Envoi…' : 'Recevoir un lien →'}</button>
          {state === 'error' && <p className="label" role="alert">{msg}</p>}
        </form>
      )}
    </div>
  );
}
