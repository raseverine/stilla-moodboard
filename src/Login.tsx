import { useState } from 'react';
import { supabase } from './supabase';

/** Passwordless sign-in: the photographer gets a link by email. */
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
  return (
    <div className="page">
      <header className="bar label"><span>Stilla · Studio</span><span>Connexion</span><span /><span /></header>
      <h1 className="title">Se connecter</h1>
      {state === 'sent' ? (
        <p className="body hint">Un lien de connexion a été envoyé à {email}. Ouvrir ce courriel sur cet appareil.</p>
      ) : (
        <form className="login" onSubmit={send}>
          <label htmlFor="email" className="label">Courriel</label>
          <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field choice" />
          <button type="submit" className="choice cta" disabled={state === 'sending'}>{state === 'sending' ? 'Envoi…' : 'Recevoir un lien →'}</button>
          {state === 'error' && <p className="label" role="alert">{msg}</p>}
        </form>
      )}
    </div>
  );
}
