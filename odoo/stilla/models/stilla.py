import datetime
import secrets

from odoo import api, fields, models


class StillaBoard(models.Model):
    _name = 'stilla.board'
    _description = 'Stilla — tableau'
    _order = 'client_updated_at desc, id desc'

    # Identifier chosen by the app (nanoid). Kept as the public id of the board.
    key = fields.Char('Identifiant', required=True, index=True, copy=False, readonly=True)
    name = fields.Char('Nom', required=True, default='Sans titre')
    owner_id = fields.Many2one(
        'res.users', 'Propriétaire', required=True, index=True, ondelete='cascade',
        default=lambda self: self.env.user)
    items = fields.Json('Contenu', default=list)
    item_count = fields.Integer('Éléments', compute='_compute_item_count')
    share_token = fields.Char('Jeton du lien client', index=True, copy=False)
    share_mode = fields.Selection(
        [('read', 'Lecture'), ('comment', 'Commentaires')], 'Mode du lien', required=True, default='comment')
    approved_at = fields.Datetime('Approuvé le')
    shoot_date = fields.Date('Date du shooting')
    client_updated_at = fields.Datetime('Modifié le', default=fields.Datetime.now)
    comment_ids = fields.One2many('stilla.comment', 'board_id', 'Discussion')
    member_ids = fields.One2many('stilla.member', 'board_id', 'Collaborateurs')
    # Bumped on every save, so two people editing the same board never overwrite each other.
    version = fields.Integer('Version', default=1, readonly=True)
    share_url = fields.Char('Lien client', compute='_compute_share_url')
    # Video calls run in Odoo Discuss: one meeting room per board, created on the first call.
    call_channel_id = fields.Many2one('discuss.channel', 'Salle d’appel', copy=False, ondelete='set null')

    _key_unique = models.Constraint('UNIQUE(key)', "Cet identifiant de tableau existe déjà.")
    _token_unique = models.Constraint('UNIQUE(share_token)', 'Ce lien client existe déjà.')

    @api.depends('items')
    def _compute_item_count(self):
        for board in self:
            board.item_count = len(board.items or [])

    def _compute_share_url(self):
        base = self.env['ir.config_parameter'].sudo().get_param('stilla.app_url', 'https://inspiration.biinome.app')
        for board in self:
            board.share_url = f"{base.rstrip('/')}/#/s/{board.share_token}" if board.share_token else False

    def _to_api(self, user=None):
        self.ensure_one()
        user = user or self.env.user
        owner = self.owner_id == user
        board = self.sudo()
        return {
            'id': self.key,
            'name': self.name,
            'items': self.items or [],
            'version': self.version,
            'role': 'owner' if owner else 'editor',
            'owner_name': board.owner_id.name,
            'members': [m._to_api() for m in board.member_ids.sorted('id')],
            'share_token': (self.share_token or None) if owner else None,
            'share_mode': self.share_mode,
            'approved_at': _iso(self.approved_at),
            'shoot_date': self.shoot_date.isoformat() if self.shoot_date else None,
            'created_at': _iso(self.create_date),
            'updated_at': _iso(self.client_updated_at or self.write_date),
        }

    def _team(self):
        """Accounts working on the board: the owner and the collaborators who accepted."""
        self.ensure_one()
        board = self.sudo()
        return board.owner_id | board.member_ids.filtered(lambda m: m.answer == 'accepted').user_id

    def _call_url(self, user=None):
        """Address of the board's video room (Odoo Discuss), creating it the first time.
        Anyone with the address joins: the studio's accounts directly, the client as a guest."""
        self.ensure_one()
        board = self.sudo()
        channel = board.call_channel_id
        if not channel:
            partners = board._team().partner_id
            channel = self.env['discuss.channel'].sudo().create({
                'name': f'Stilla · {board.name or "Mood board"}',
                'channel_type': 'channel',
                'group_public_id': False,
                'default_display_mode': 'video_full_screen',
            })
            channel._add_members(partners=partners)
            board.call_channel_id = channel
        if user and not user._is_public() and user.partner_id not in channel.channel_member_ids.partner_id:
            channel._add_members(partners=user.partner_id)
        base = self.env['ir.config_parameter'].sudo().get_param('web.base.url', '').rstrip('/')
        return base + channel.invitation_url

    def _to_shared(self):
        """What a client sees through the share link: never the internal photo notes."""
        self.ensure_one()
        items = [{k: v for k, v in i.items() if k != 'annotation'} if isinstance(i, dict) else i
                 for i in (self.items or [])]
        return {
            'id': self.key,
            'name': self.name,
            'items': items,
            'share_mode': self.share_mode,
            'approved_at': _iso(self.approved_at),
            'shoot_date': self.shoot_date.isoformat() if self.shoot_date else None,
            'updated_at': _iso(self.client_updated_at or self.write_date),
            'comments': [c._to_api() for c in self.comment_ids.sorted('id')],
        }


class StillaMember(models.Model):
    _name = 'stilla.member'
    _description = 'Stilla — collaborateur'
    _rec_name = 'email'
    _order = 'id'

    board_id = fields.Many2one('stilla.board', 'Tableau', required=True, index=True, ondelete='cascade')
    email = fields.Char('Courriel', required=True, index=True)
    user_id = fields.Many2one('res.users', 'Compte', index=True, ondelete='cascade')
    invited_by_id = fields.Many2one('res.users', 'Invité par', ondelete='set null', default=lambda self: self.env.user)
    # The invitation is a request: the board only joins the person's list once they accept it in the app.
    answer = fields.Selection([('waiting', 'En attente'), ('accepted', 'Acceptée'), ('declined', 'Refusée')],
                              'Réponse', default='waiting', required=True)
    answered_at = fields.Datetime('Répondu le')
    # The owner has seen the answer in their notifications.
    answer_seen = fields.Boolean('Réponse vue', default=True)
    state = fields.Selection([('pending', 'Invitation envoyée'), ('invited', 'En attente de réponse'),
                              ('active', 'Actif'), ('declined', 'Refusée')], compute='_compute_state', store=True)

    _board_email_unique = models.Constraint('UNIQUE(board_id, email)', 'Cette personne collabore déjà sur ce tableau.')

    @api.depends('user_id', 'answer')
    def _compute_state(self):
        for m in self:
            m.state = ('declined' if m.answer == 'declined' else 'active' if m.answer == 'accepted'
                       else 'invited' if m.user_id else 'pending')

    def _respond(self, accept):
        self.sudo().write({'answer': 'accepted' if accept else 'declined', 'answered_at': fields.Datetime.now(),
                           'answer_seen': False})

    def _to_api(self):
        self.ensure_one()
        return {'email': self.email, 'name': self.user_id.name or None, 'state': self.state}

    def _to_invitation(self):
        """A collaboration request, as the invited person sees it in the app."""
        self.ensure_one()
        m = self.sudo()
        return {
            'id': m.id, 'board_id': m.board_id.key, 'board_name': m.board_id.name or 'Sans titre',
            'from': (m.invited_by_id or m.board_id.owner_id).name, 'item_count': m.board_id.item_count,
            'created_at': _iso(m.write_date or m.create_date),
        }

    def _to_answer(self):
        """The invited person's answer, as the owner sees it in the app."""
        self.ensure_one()
        m = self.sudo()
        return {
            'id': m.id, 'board_id': m.board_id.key, 'board_name': m.board_id.name or 'Sans titre',
            'who': m.user_id.name or m.email, 'accepted': m.answer == 'accepted', 'answered_at': _iso(m.answered_at),
        }


class StillaComment(models.Model):
    _name = 'stilla.comment'
    _description = 'Stilla — commentaire'
    _order = 'id'

    board_id = fields.Many2one('stilla.board', 'Tableau', required=True, index=True, ondelete='cascade')
    author = fields.Char('Auteur', required=True)
    # True for the studio side (owner or collaborator), False for the client link.
    from_owner = fields.Boolean('Du studio')
    author_id = fields.Many2one('res.users', 'Compte', ondelete='set null')
    # 'call': "X started a video call", shown with a button to join.
    # 'meeting': a meeting planned from the board (start, length), shown as a card.
    kind = fields.Selection([('text', 'Message'), ('call', 'Appel vidéo'), ('meeting', 'Rencontre')],
                            default='text', required=True)
    body = fields.Text('Message', required=True)
    meeting_start = fields.Datetime('Rencontre le')
    meeting_minutes = fields.Integer('Durée (minutes)')
    meeting_cancelled = fields.Boolean('Rencontre annulée')
    # The matching event in Odoo's agenda, when the Calendar app is installed (no hard dependency).
    calendar_event_ref = fields.Integer('Événement Agenda')

    def _plan_in_agenda(self):
        """Puts the meeting in Odoo's agenda for the studio side (owner and collaborators),
        who then get Odoo's usual invitation by email. Skipped if Calendar isn't installed."""
        self.ensure_one()
        if 'calendar.event' not in self.env:
            return
        board = self.board_id.sudo()
        partners = board._team().partner_id
        start = self.meeting_start
        lines = [f'Board Stilla : {board.name or "Sans titre"}', f'Planifiée par {self.author}' + ('' if self.from_owner else ' (client)')]
        if self.body and self.body != 'Rencontre':
            lines.insert(0, self.body)
        if board.call_channel_id:
            lines.append('Appel vidéo : ' + board._call_url())
        event = self.env['calendar.event'].sudo().create({
            'name': f'Stilla · {board.name or "Mood board"}' + (f' · {self.body}' if self.body and self.body != 'Rencontre' else ''),
            'start': start,
            'stop': start + datetime.timedelta(minutes=self.meeting_minutes or 60),
            'user_id': board.owner_id.id,
            'partner_ids': [(6, 0, partners.ids)],
            'description': '<br/>'.join(lines),
        })
        self.sudo().calendar_event_ref = event.id

    def _cancel_meeting(self):
        self.ensure_one()
        self.sudo().meeting_cancelled = True
        if self.calendar_event_ref and 'calendar.event' in self.env:
            self.env['calendar.event'].sudo().browse(self.calendar_event_ref).exists().unlink()

    def _to_api(self):
        self.ensure_one()
        return {
            'id': self.id, 'author': self.author, 'from_owner': self.from_owner, 'author_id': self.author_id.id or None, 'kind': self.kind,
            'body': self.body, 'created_at': _iso(self.create_date),
            **({'meeting_start': _iso(self.meeting_start), 'meeting_minutes': self.meeting_minutes,
                'meeting_cancelled': self.meeting_cancelled} if self.kind == 'meeting' else {}),
        }


class StillaPhoto(models.Model):
    _name = 'stilla.photo'
    _description = 'Stilla — photo'
    _order = 'id desc'

    key = fields.Char('Clé', required=True, index=True, copy=False, readonly=True,
                      default=lambda self: secrets.token_urlsafe(16))
    owner_id = fields.Many2one(
        'res.users', 'Propriétaire', required=True, index=True, ondelete='cascade',
        default=lambda self: self.env.user)
    image = fields.Binary('Image', attachment=True, required=True)
    mimetype = fields.Char('Type', required=True)

    _key_unique = models.Constraint('UNIQUE(key)', 'Clé de photo en double.')


def _iso(dt):
    return dt.isoformat() + 'Z' if dt else None
