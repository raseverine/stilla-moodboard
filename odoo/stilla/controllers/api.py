"""JSON API for the Stilla app.

The app is served on its own domain (inspiration.biinome.app) and the reverse
proxy forwards /stilla/* of that domain to this Odoo, so the Odoo session
cookie is first-party for the app: no API key ever ships in the browser.

Every write requires a JSON body (or, for uploads, the X-Stilla header):
a browser cannot send either cross-site without a CORS preflight, which
Odoo does not grant, so a foreign page cannot act with someone's session.
"""
import base64
import datetime
import ipaddress
import socket
from urllib.parse import urljoin, urlparse

import requests
import functools
import json
import logging
import re
from markupsafe import escape

from odoo import fields, http
from odoo.exceptions import AccessDenied, AccessError, UserError, ValidationError
from odoo.http import request

_logger = logging.getLogger(__name__)

MAX_ITEMS_BYTES = 5 * 1024 * 1024
MAX_PHOTO_BYTES = 25 * 1024 * 1024
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
KEY_RE = re.compile(r'^[\w-]{4,64}$')


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class ConflictError(Exception):
    def __init__(self, board):
        super().__init__('conflict')
        self.board = board


def _reply(data, status=200):
    return request.make_json_response(data, status=status, headers=[('Cache-Control', 'no-store')])


def endpoint(login=False, write=False):
    """Wraps a route: JSON errors, optional login check, optional write guard."""
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kw):
            try:
                if write and request.httprequest.method != 'GET':
                    ctype = request.httprequest.headers.get('Content-Type', '')
                    if 'application/json' not in ctype and request.httprequest.headers.get('X-Stilla') != '1':
                        raise ApiError('Requête refusée.', 403)
                if login and request.env.user._is_public():
                    raise ApiError('Session expirée : se reconnecter.', 401)
                return _reply(fn(*args, **kw))
            except ApiError as e:
                return _reply({'error': str(e)}, e.status)
            except ConflictError as e:
                return _reply({'error': 'Modifié ailleurs entre-temps.', 'board': e.board}, 409)
            except AccessDenied:
                return _reply({'error': 'Courriel ou mot de passe incorrect.'}, 401)
            except AccessError:
                return _reply({'error': 'Accès refusé.'}, 403)
            except (UserError, ValidationError) as e:
                return _reply({'error': str(e.args[0] if e.args else e)}, 422)
            except Exception:
                _logger.exception('Stilla API error on %s', request.httprequest.path)
                return _reply({'error': 'Erreur du serveur.'}, 500)
        return wrapper
    return deco


def _body():
    try:
        data = json.loads(request.httprequest.get_data(as_text=True) or '{}')
    except ValueError:
        raise ApiError('JSON invalide.')
    if not isinstance(data, dict):
        raise ApiError('JSON invalide.')
    return data


def _me():
    user = request.env.user
    return {'id': user.id, 'name': user.name, 'email': user.email or user.login}


def _meeting_vals(data):
    """Start (UTC) and length of a planned meeting, checked."""
    start = _parse_dt(data.get('start'))
    now = fields.Datetime.now()
    if not start or start < now - datetime.timedelta(minutes=5) or start > now + datetime.timedelta(days=400):
        raise ApiError('Choisir une date et une heure à venir.')
    try:
        minutes = int(data.get('minutes') or 60)
    except (TypeError, ValueError):
        raise ApiError('Durée invalide.')
    if not 15 <= minutes <= 480:
        raise ApiError('Durée invalide.')
    note = (data.get('note') or '').strip()[:200]
    return {'kind': 'meeting', 'meeting_start': start.replace(second=0, microsecond=0), 'meeting_minutes': minutes,
            'body': note or 'Rencontre'}


def _parse_date(value):
    """A day as 'YYYY-MM-DD', or nothing."""
    if not value:
        return False
    try:
        return datetime.date.fromisoformat(str(value)[:10])
    except ValueError:
        raise ApiError('Date invalide.')


def _parse_dt(value):
    if not value:
        return False
    try:
        return fields.Datetime.to_datetime(str(value).replace('T', ' ').replace('Z', '')[:19])
    except ValueError:
        raise ApiError('Date invalide.')


def _key(value):
    if not isinstance(value, str) or not KEY_RE.match(value):
        raise ApiError('Identifiant invalide.')
    return value


def _download_image(url):
    """Downloads an image from another website for the app (which the browser may not be
    allowed to read). Only public http(s) addresses: never the server's own network."""
    for _hop in range(4):
        parsed = urlparse(url or '')
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            raise ApiError('Adresse d’image invalide.')
        try:
            infos = socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == 'https' else 80))
        except socket.gaierror:
            raise ApiError('Site introuvable.', 404)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if not ip.is_global:
                raise ApiError('Adresse d’image refusée.', 403)
        res = requests.get(url, timeout=10, stream=True, allow_redirects=False,
                           headers={'User-Agent': 'Mozilla/5.0 (Stilla)', 'Accept': 'image/*'})
        if res.is_redirect:
            url = urljoin(url, res.headers.get('Location', ''))
            continue
        if res.status_code != 200:
            raise ApiError(f'Image indisponible ({res.status_code}).', 404)
        mimetype = (res.headers.get('Content-Type') or '').split(';')[0].strip().lower()
        if not mimetype.startswith('image/') or 'svg' in mimetype:
            raise ApiError('Ce n’est pas une image.', 415)
        content = b''
        for chunk in res.iter_content(65536):
            content += chunk
            if len(content) > MAX_PHOTO_BYTES:
                raise ApiError('Photo trop lourde (25 Mo maximum).', 413)
        return content, mimetype
    raise ApiError('Trop de redirections.')


class StillaApi(http.Controller):

    # ---------------------------------------------------------------- comptes

    @http.route('/stilla/api/session', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    @endpoint()
    def session(self):
        user = request.env.user
        return {
            'user': None if user._is_public() else _me(),
            'signup_open': request.env['ir.config_parameter'].sudo().get_param('stilla.signup_open', '1') == '1',
        }

    @http.route('/stilla/api/login', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def login(self):
        data = _body()
        login = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''
        if not login or not password:
            raise ApiError('Courriel et mot de passe requis.')
        return {'user': self._authenticate(login, password)}

    def _authenticate(self, login, password):
        credential = {'login': login, 'password': password, 'type': 'password'}
        auth_info = request.session.authenticate(request.env, credential)
        if auth_info.get('uid') != request.session.uid:
            # Two-factor authentication is on for this account: finish on the ERP's own page.
            request.session.logout(keep_db=True)
            raise ApiError('Ce compte utilise la double authentification : se connecter sur erp.biinome.app.', 403)
        request.update_env(user=request.session.uid)
        self._claim_invitations()
        return _me()

    def _claim_invitations(self):
        """Boards someone was invited to before having an account become theirs to edit."""
        user = request.env.user
        emails = {e for e in ((user.email or '').strip().lower(), (user.login or '').strip().lower()) if e}
        if emails:
            pending = request.env['stilla.member'].sudo().search([('email', 'in', list(emails)), ('user_id', '=', False)])
            pending.write({'user_id': user.id})

    @http.route('/stilla/api/logout', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def logout(self):
        request.session.logout(keep_db=True)
        return {'ok': True}

    @http.route('/stilla/api/signup', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def signup(self):
        ICP = request.env['ir.config_parameter'].sudo()
        if ICP.get_param('stilla.signup_open', '1') != '1':
            raise ApiError('Les inscriptions sont fermées. Demander un accès au studio.', 403)
        data = _body()
        email = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''
        name = (data.get('name') or '').strip() or email.split('@')[0]
        if not EMAIL_RE.match(email):
            raise ApiError('Adresse courriel invalide.')
        if len(password) < 8:
            raise ApiError('Mot de passe trop court : 8 caractères minimum.')
        Users = request.env['res.users'].sudo().with_context(active_test=False)
        if Users.search_count(['|', ('login', '=ilike', email), ('email', '=ilike', email)], limit=1):
            raise ApiError('Un compte existe déjà avec ce courriel. Se connecter, ou « Mot de passe oublié ».', 409)
        user = Users.with_context(no_reset_password=True)._create_user_from_template({
            'login': email, 'email': email, 'name': name[:120], 'password': password,
        })
        user.write({'group_ids': [(4, request.env.ref('stilla.group_stilla_user').id)]})
        _logger.info('Stilla: new account %s (#%s)', email, user.id)
        return {'user': self._authenticate(email, password)}

    @http.route('/stilla/api/reset', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def reset(self):
        email = (_body().get('email') or '').strip().lower()
        if not EMAIL_RE.match(email):
            raise ApiError('Adresse courriel invalide.')
        try:
            request.env['res.users'].sudo().reset_password(email)
        except UserError:
            raise
        except Exception as e:  # no account: answer the same, so addresses cannot be probed
            _logger.info('Stilla: reset for unknown address (%s)', e)
        return {'ok': True}

    @http.route('/stilla/api/password', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def password(self):
        data = _body()
        new = data.get('password') or ''
        if len(new) < 8:
            raise ApiError('Mot de passe trop court : 8 caractères minimum.')
        request.env['res.users'].change_password(data.get('old_password') or '', new)
        # Changing the password invalidates the session token: sign in again with the new one.
        return {'user': self._authenticate(request.env.user.login, new)}

    # --------------------------------------------------------------- tableaux

    def _mine(self):
        # Own boards and boards shared for editing. Rules already say this, except for
        # administrators, who see everything in the ERP: filter explicitly.
        # Collaborators only once they have accepted the invitation.
        uid = request.env.uid
        return ['|', ('owner_id', '=', uid), ('member_ids', 'any', [('user_id', '=', uid), ('answer', '=', 'accepted')])]

    def _boards(self):
        return request.env['stilla.board'].search(self._mine())

    def _board(self, key, owner=False):
        board = request.env['stilla.board'].search([('key', '=', _key(key))] + self._mine(), limit=1)
        if not board:
            raise ApiError('Tableau introuvable.', 404)
        if owner and board.owner_id != request.env.user:
            raise ApiError('Seul le propriétaire du board peut faire cela.', 403)
        return board

    @http.route('/stilla/api/boards', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    @endpoint(login=True)
    def boards(self):
        return {'boards': [b._to_api() for b in self._boards()]}

    @http.route('/stilla/api/boards/<string:key>', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    @endpoint(login=True)
    def board_get(self, key):
        return {'board': self._board(key)._to_api()}

    @http.route('/stilla/api/boards/save', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_save(self):
        data = _body()
        key = _key(data.get('id'))
        items = data.get('items') or []
        if not isinstance(items, list):
            raise ApiError('Contenu invalide.')
        if len(json.dumps(items)) > MAX_ITEMS_BYTES:
            raise ApiError('Tableau trop lourd.', 413)
        vals = {
            'name': (data.get('name') or 'Sans titre')[:200],
            'items': items,
            'client_updated_at': _parse_dt(data.get('updated_at')) or fields.Datetime.now(),
        }
        if 'shoot_date' in data:
            vals['shoot_date'] = _parse_date(data.get('shoot_date'))
        existing = request.env['stilla.board'].sudo().search([('key', '=', key)], limit=1)
        board = existing and request.env['stilla.board'].search([('id', '=', existing.id)] + self._mine())
        if existing and not board:
            raise ApiError('Tableau introuvable.', 404)
        if not board or board.owner_id == request.env.user:
            # Sharing settings belong to the owner; collaborators only edit the content.
            token = data.get('share_token') or False
            if token:
                _key(token)
            vals.update(share_token=token, share_mode='read' if data.get('share_mode') == 'read' else 'comment')
        if board:
            base = data.get('base_version')
            if base is not None and base != board.version:
                # Someone else saved in between: the app merges its changes and tries again.
                raise ConflictError(board._to_api())
            vals['version'] = board.version + 1
            board.write(vals)
        else:
            board = request.env['stilla.board'].create({**vals, 'key': key, 'owner_id': request.env.uid})
        return {'board': board._to_api()}

    @http.route('/stilla/api/boards/delete', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_delete(self):
        board = self._board(_body().get('id'))
        if board.owner_id == request.env.user:
            board.unlink()
        else:
            # A collaborator "deleting" a board only leaves it.
            board.sudo().member_ids.filtered(lambda m: m.user_id == request.env.user).unlink()
        return {'ok': True}

    @http.route('/stilla/api/boards/<string:key>/members', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_invite(self, key):
        board = self._board(key, owner=True)
        email = (_body().get('email') or '').strip().lower()
        if not EMAIL_RE.match(email):
            raise ApiError('Adresse courriel invalide.')
        me = request.env.user
        if email in {(me.email or '').lower(), me.login.lower()}:
            raise ApiError('C’est votre propre adresse.')
        user = request.env['res.users'].sudo().search(['|', ('login', '=ilike', email), ('email', '=ilike', email)], limit=1)
        member = board.sudo().member_ids.filtered(lambda m: m.email == email)
        if member and member.answer != 'declined':
            raise ApiError('Cette personne collabore déjà sur ce board.', 409)
        vals = {'user_id': user.id or False, 'invited_by_id': me.id, 'answer': 'waiting', 'answered_at': False,
                'answer_seen': True}
        if member:
            # Declined earlier: ask again.
            member.write(vals)
        else:
            request.env['stilla.member'].sudo().create({'board_id': board.id, 'email': email, **vals})
        # Someone with an account gets the request in the app (notifications); the others by email,
        # to create their account first.
        if not user:
            self._send_invitation(board, email)
        return {'board': board._to_api()}

    @http.route('/stilla/api/boards/<string:key>/members/remove', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_uninvite(self, key):
        board = self._board(key, owner=True)
        email = (_body().get('email') or '').strip().lower()
        board.sudo().member_ids.filtered(lambda m: m.email == email).unlink()
        return {'board': board._to_api()}

    def _send_invitation(self, board, email):
        ICP = request.env['ir.config_parameter'].sudo()
        app = ICP.get_param('stilla.app_url', 'https://inspiration.biinome.app').rstrip('/')
        inviter = request.env.user.name
        name = escape(board.name or 'Mood board')
        link = f'{app}/#/'
        how = ('Créez votre compte Stilla avec cette adresse (« Créer un compte ») : '
               'l’invitation vous attendra dans les notifications de l’app, pour l’accepter.')
        body = (f'<p>Bonjour,</p><p>{escape(inviter)} vous invite à collaborer sur le mood board « {name} ».</p>'
                f'<p><a href="{link}">{link}</a></p><p>{how}</p><p>Stilla</p>')
        request.env['mail.mail'].sudo().create({
            'subject': f'{inviter} vous invite sur « {board.name or "Mood board"} »',
            'email_to': email,
            'body_html': body,
            'auto_delete': True,
        })

    # ---------------------------------------------------------- notifications

    @http.route('/stilla/api/notifications', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    @endpoint(login=True)
    def notifications(self):
        """Collaboration requests waiting for an answer, and answers to the requests I sent."""
        Member = request.env['stilla.member'].sudo()
        uid = request.env.uid
        asked = Member.search([('user_id', '=', uid), ('answer', '=', 'waiting')], order='write_date desc, id desc')
        answered = Member.search([('board_id.owner_id', '=', uid), ('answer', '!=', 'waiting'), ('answer_seen', '=', False)],
                                 order='answered_at desc, id desc')
        return {'invitations': [m._to_invitation() for m in asked], 'answers': [m._to_answer() for m in answered]}

    def _my_invitation(self, ident):
        member = request.env['stilla.member'].sudo().search(
            [('id', '=', ident if isinstance(ident, int) else 0), ('user_id', '=', request.env.uid), ('answer', '=', 'waiting')])
        if not member:
            raise ApiError('Invitation introuvable ou déjà traitée.', 404)
        return member

    @http.route('/stilla/api/notifications/accept', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def invitation_accept(self):
        member = self._my_invitation(_body().get('id'))
        member._respond(True)
        return {'board': request.env['stilla.board'].browse(member.board_id.id)._to_api()}

    @http.route('/stilla/api/notifications/decline', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def invitation_decline(self):
        self._my_invitation(_body().get('id'))._respond(False)
        return {'ok': True}

    @http.route('/stilla/api/notifications/seen', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def answer_seen(self):
        ids = [i for i in (_body().get('ids') or []) if isinstance(i, int)]
        request.env['stilla.member'].sudo().search(
            [('id', 'in', ids), ('board_id.owner_id', '=', request.env.uid)]).write({'answer_seen': True})
        return {'ok': True}

    @http.route('/stilla/api/boards/<string:key>/comments', type='http', auth='public',
                methods=['GET'], csrf=False, readonly=True)
    @endpoint(login=True)
    def board_comments(self, key):
        return {'comments': [c._to_api() for c in self._board(key).comment_ids.sorted('id')]}

    @http.route('/stilla/api/boards/<string:key>/reply', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_reply(self, key):
        body = (_body().get('body') or '').strip()
        if not 1 <= len(body) <= 2000:
            raise ApiError('Message vide ou trop long.')
        board = self._board(key)
        request.env['stilla.comment'].create({
            'board_id': board.id, 'author': request.env.user.name or 'Studio', 'from_owner': True,
            'author_id': request.env.uid, 'body': body,
        })
        return {'comments': [c._to_api() for c in board.comment_ids.sorted('id')]}

    @http.route('/stilla/api/boards/<string:key>/call', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_call(self, key):
        board = self._board(key)
        url = board._call_url(request.env.user)
        if _body().get('announce'):
            request.env['stilla.comment'].sudo().create({
                'board_id': board.id, 'author': request.env.user.name or 'Studio', 'from_owner': True,
                'author_id': request.env.uid, 'kind': 'call', 'body': 'a lancé un appel vidéo',
            })
        return {'url': url}

    @http.route('/stilla/api/boards/<string:key>/meeting', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_meeting(self, key):
        board = self._board(key)
        meeting = request.env['stilla.comment'].sudo().create({
            'board_id': board.id, 'author': request.env.user.name or 'Studio', 'from_owner': True,
            'author_id': request.env.uid, **_meeting_vals(_body()),
        })
        meeting._plan_in_agenda()
        return {'comments': [c._to_api() for c in board.comment_ids.sorted('id')]}

    @http.route('/stilla/api/boards/<string:key>/meeting/cancel', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def board_meeting_cancel(self, key):
        board = self._board(key)
        meeting = board.comment_ids.filtered(lambda c: c.id == _body().get('id') and c.kind == 'meeting')
        if not meeting:
            raise ApiError('Rencontre introuvable.', 404)
        meeting._cancel_meeting()
        return {'comments': [c._to_api() for c in board.comment_ids.sorted('id')]}

    # ----------------------------------------------------------------- photos

    @http.route('/stilla/api/photos', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def photo_upload(self):
        file = request.httprequest.files.get('file')
        if not file:
            raise ApiError('Aucun fichier.')
        mimetype = (file.mimetype or '').lower()
        if not mimetype.startswith('image/') or 'svg' in mimetype:
            raise ApiError('Seules les images sont acceptées.', 415)
        content = file.read(MAX_PHOTO_BYTES + 1)
        if len(content) > MAX_PHOTO_BYTES:
            raise ApiError('Photo trop lourde (25 Mo maximum).', 413)
        photo = request.env['stilla.photo'].create({
            'image': base64.b64encode(content), 'mimetype': mimetype, 'owner_id': request.env.uid,
        })
        return {'id': 'p/' + photo.key}

    @http.route('/stilla/api/photos/import', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def photo_import(self):
        """Keeps a copy of an image from another site (dropped, pasted or clipped)."""
        content, mimetype = _download_image(_body().get('url'))
        photo = request.env['stilla.photo'].create({
            'image': base64.b64encode(content), 'mimetype': mimetype, 'owner_id': request.env.uid,
        })
        return {'id': 'p/' + photo.key}

    @http.route('/stilla/api/photos/remote', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    def photo_remote(self, url=None):
        """Relays an image kept as a link, so the app can read its pixels (color palette, crop)."""
        if request.env.user._is_public():
            return _reply({'error': 'Session expirée : se reconnecter.'}, 401)
        try:
            content, mimetype = _download_image(url)
        except ApiError as e:
            return _reply({'error': str(e)}, e.status)
        return request.make_response(content, headers=[('Content-Type', mimetype), ('Cache-Control', 'private, max-age=3600')])

    @http.route('/stilla/api/photos/delete', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(login=True, write=True)
    def photo_delete(self):
        ident = _body().get('id') or ''
        key = _key(ident[2:] if ident.startswith('p/') else ident)
        request.env['stilla.photo'].search([('key', '=', key), ('owner_id', '=', request.env.uid)]).unlink()
        return {'ok': True}

    @http.route('/stilla/photo/<string:key>', type='http', auth='public', methods=['GET'], readonly=True)
    def photo(self, key):
        # Like a public bucket: the random key is the access right, so a shared board can show its photos.
        if not KEY_RE.match(key):
            return request.not_found()
        photo = request.env['stilla.photo'].sudo().search([('key', '=', key)], limit=1)
        if not photo:
            return request.not_found()
        stream = request.env['ir.binary']._get_stream_from(photo, 'image', mimetype=photo.mimetype)
        return stream.get_response(max_age=31536000, immutable=True)

    # ------------------------------------------------------------ lien client

    def _shared(self, token, need_comment=False):
        board = request.env['stilla.board'].sudo().search([('share_token', '=', _key(token))], limit=1)
        if not board:
            raise ApiError('Lien invalide.', 404)
        if need_comment and board.share_mode != 'comment':
            raise ApiError('Les commentaires sont fermés sur ce tableau.', 403)
        return board

    @http.route('/stilla/api/s/<string:token>', type='http', auth='public', methods=['GET'], csrf=False, readonly=True)
    @endpoint()
    def shared(self, token):
        return {'board': self._shared(token)._to_shared()}

    @http.route('/stilla/api/s/<string:token>/comment', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def shared_comment(self, token):
        data = _body()
        body = (data.get('body') or '').strip()
        if not 1 <= len(body) <= 2000:
            raise ApiError('Message vide ou trop long.')
        author = (data.get('author') or '').strip()[:80] or 'Client'
        board = self._shared(token, need_comment=True)
        request.env['stilla.comment'].sudo().create({'board_id': board.id, 'author': author, 'body': body})
        return {'ok': True}

    @http.route('/stilla/api/s/<string:token>/call', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def shared_call(self, token):
        board = self._shared(token, need_comment=True)
        url = board._call_url()
        data = _body()
        if data.get('announce'):
            request.env['stilla.comment'].sudo().create({
                'board_id': board.id, 'author': (data.get('author') or '').strip()[:80] or 'Client',
                'kind': 'call', 'body': 'a lancé un appel vidéo',
            })
        return {'url': url}

    @http.route('/stilla/api/s/<string:token>/meeting', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def shared_meeting(self, token):
        board = self._shared(token, need_comment=True)
        data = _body()
        meeting = request.env['stilla.comment'].sudo().create({
            'board_id': board.id, 'author': (data.get('author') or '').strip()[:80] or 'Client', **_meeting_vals(data),
        })
        meeting._plan_in_agenda()
        return {'ok': True}

    @http.route('/stilla/api/s/<string:token>/approve', type='http', auth='public', methods=['POST'], csrf=False)
    @endpoint(write=True)
    def shared_approve(self, token):
        board = self._shared(token, need_comment=True)
        board.write({'approved_at': fields.Datetime.now() if _body().get('approved') else False})
        return {'ok': True}
