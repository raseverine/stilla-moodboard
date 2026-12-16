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
    client_updated_at = fields.Datetime('Modifié le', default=fields.Datetime.now)
    comment_ids = fields.One2many('stilla.comment', 'board_id', 'Commentaires')
    share_url = fields.Char('Lien client', compute='_compute_share_url')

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

    def _to_api(self):
        self.ensure_one()
        return {
            'id': self.key,
            'name': self.name,
            'items': self.items or [],
            'share_token': self.share_token or None,
            'share_mode': self.share_mode,
            'approved_at': _iso(self.approved_at),
            'created_at': _iso(self.create_date),
            'updated_at': _iso(self.client_updated_at or self.write_date),
        }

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
            'updated_at': _iso(self.client_updated_at or self.write_date),
            'comments': [c._to_api() for c in self.comment_ids.sorted('id')],
        }


class StillaComment(models.Model):
    _name = 'stilla.comment'
    _description = 'Stilla — commentaire'
    _order = 'id'

    board_id = fields.Many2one('stilla.board', 'Tableau', required=True, index=True, ondelete='cascade')
    author = fields.Char('Auteur', required=True)
    from_owner = fields.Boolean('Du studio')
    body = fields.Text('Message', required=True)

    def _to_api(self):
        self.ensure_one()
        return {
            'id': self.id, 'author': self.author, 'from_owner': self.from_owner,
            'body': self.body, 'created_at': _iso(self.create_date),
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
