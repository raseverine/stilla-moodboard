/**
 * « Extension » page (#/extension): download the « Ajouter à Stilla » clipper for Safari or Chrome,
 * with the install steps. Public, so the link can be sent to anyone.
 * The files come from public/extension/ (see extension/README.md to refresh them).
 */

type Browser = 'safari' | 'chrome' | 'other';

function detect(): Browser {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|Android/i.test(ua)) return 'other';
  if (/Chrome|Chromium|CriOS|Edg\//.test(ua)) return 'chrome';
  if (/Safari/.test(ua) && /Macintosh/.test(ua)) return 'safari';
  return 'other';
}

const SAFARI = '/extension/Stilla-Safari.zip';
const CHROME = '/extension/Stilla-Chrome.zip';

export default function ExtensionPage() {
  const browser = detect();
  const safari = (
    <section className="ext-col" key="safari">
      <h2 className="choice accent">Safari · Mac</h2>
      <p className="label dim2">macOS 12 ou plus récent · app signée et vérifiée par Apple</p>
      <a className="choice cta ext-dl" href={SAFARI} download>Télécharger pour Safari ↓</a>
      <ol className="body ext-steps">
        <li>Ouvrir le fichier téléchargé, puis glisser <b>Stilla.app</b> dans le dossier Applications.</li>
        <li>Ouvrir Stilla.app une fois. Une petite fenêtre s'affiche : vous pouvez la fermer.</li>
        <li>Dans Safari › Réglages… › Extensions, cocher <b>Stilla</b>.</li>
        <li>Toujours dans Extensions › Stilla › « Modifier les sites web… », mettre <b>Autres sites web</b> sur « Autoriser ».</li>
        <li>Revenir ici et se connecter : vos boards apparaissent dans le clic droit sur une image.</li>
      </ol>
    </section>
  );
  const chrome = (
    <section className="ext-col" key="chrome">
      <h2 className="choice accent">Chrome · Edge · Brave</h2>
      <p className="label dim2">Mac et PC · installation en mode développeur</p>
      <a className="choice cta ext-dl" href={CHROME} download>Télécharger pour Chrome ↓</a>
      <ol className="body ext-steps">
        <li>Ouvrir le fichier téléchargé : il donne un dossier <b>Stilla-Chrome</b>. Le ranger dans Documents, et ne plus le déplacer ni le supprimer.</li>
        <li>Taper <b>chrome://extensions</b> dans la barre d'adresse, puis activer le <b>Mode développeur</b> (en haut à droite).</li>
        <li>Cliquer sur <b>Charger l'extension non empaquetée</b> et choisir le dossier Stilla-Chrome.</li>
        <li>Épingler l'icône Stilla avec la pièce de puzzle de la barre d'outils, si vous le souhaitez.</li>
        <li>Revenir ici et se connecter : vos boards apparaissent dans le clic droit sur une image.</li>
      </ol>
    </section>
  );
  return (
    <div className="page">
      <header className="bar label">
        <span>Stilla · Studio</span>
        <span>Extension</span>
        <span />
        <a className="end" href="#/">← Retour aux boards</a>
      </header>
      <h1 className="title">Ajouter à Stilla</h1>
      <p className="body ext-intro">
        Faites un clic droit sur une image, sur n'importe quel site, puis <b>Ajouter à Stilla</b> :
        l'image arrive sur le board de votre choix, sans quitter la page.
        {browser === 'other' && ' L\'extension fonctionne sur ordinateur (Safari sur Mac, ou Chrome).'}
      </p>
      <div className="ext-cols">{browser === 'chrome' ? [chrome, safari] : [safari, chrome]}</div>
    </div>
  );
}
