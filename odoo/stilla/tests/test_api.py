import json

from odoo.tests import HttpCase, tagged

JSON = {'Content-Type': 'application/json'}


@tagged('post_install', '-at_install')
class TestStillaApi(HttpCase):

    def setUp(self):
        super().setUp()
        self.env['ir.config_parameter'].sudo().set_param('stilla.signup_open', '1')

    def call(self, path, data=None, headers=JSON):
        if data is None:
            r = self.url_open(path)
        else:
            r = self.url_open(path, data=json.dumps(data), headers=headers)
        return r.status_code, (r.json() if r.headers.get('Content-Type', '').startswith('application/json') else r.content)

    def signup(self, email, password='motdepasse1'):
        return self.call('/stilla/api/signup', {'email': email, 'password': password, 'name': 'Test'})

    def test_01_signup_login_logout(self):
        st, r = self.call('/stilla/api/session')
        self.assertEqual((st, r['user']), (200, None))
        st, r = self.signup('ana@example.com')
        self.assertEqual(st, 200, r)
        self.assertEqual(r['user']['email'], 'ana@example.com')
        user = self.env['res.users'].search([('login', '=', 'ana@example.com')])
        self.assertTrue(user._is_portal())
        self.assertIn(self.env.ref('stilla.group_stilla_user'), user.group_ids)
        self.assertEqual(self.call('/stilla/api/session')[1]['user']['email'], 'ana@example.com')
        # Same address twice is refused.
        self.call('/stilla/api/logout', {})
        self.assertEqual(self.signup('ANA@example.com')[0], 409)
        self.assertIsNone(self.call('/stilla/api/session')[1]['user'])
        self.assertEqual(self.call('/stilla/api/login', {'email': 'ana@example.com', 'password': 'faux-mdp-1'})[0], 401)
        st, r = self.call('/stilla/api/login', {'email': 'Ana@example.com', 'password': 'motdepasse1'})
        self.assertEqual(st, 200, r)

    def test_02_boards_are_private(self):
        self.signup('bea@example.com')
        items = [{'id': 'i1', 'type': 'image', 'annotation': 'Lumière douce'}, {'id': 'n1', 'type': 'note'}]
        st, r = self.call('/stilla/api/boards/save', {'id': 'board-abc', 'name': 'Mariage', 'items': items,
                                                       'share_mode': 'comment', 'updated_at': '2026-12-16T20:00:00.000Z'})
        self.assertEqual(st, 200, r)
        st, r = self.call('/stilla/api/boards')
        self.assertEqual([b['name'] for b in r['boards']], ['Mariage'])
        self.assertEqual(r['boards'][0]['items'], items)
        # Update in place.
        self.call('/stilla/api/boards/save', {'id': 'board-abc', 'name': 'Mariage 2', 'items': items})
        self.assertEqual(self.call('/stilla/api/boards')[1]['boards'][0]['name'], 'Mariage 2')
        # Another photographer sees nothing and cannot overwrite it.
        self.call('/stilla/api/logout', {})
        self.signup('cle@example.com')
        self.assertEqual(self.call('/stilla/api/boards')[1]['boards'], [])
        self.assertEqual(self.call('/stilla/api/boards/save', {'id': 'board-abc', 'name': 'Volé', 'items': []})[0], 404)
        self.assertEqual(self.call('/stilla/api/boards/delete', {'id': 'board-abc'})[0], 404)
        self.assertEqual(self.env['stilla.board'].search([('key', '=', 'board-abc')]).name, 'Mariage 2')
        # Logged out: refused.
        self.call('/stilla/api/logout', {})
        self.assertEqual(self.call('/stilla/api/boards')[0], 401)

    def test_03_share_link(self):
        self.signup('dan@example.com')
        items = [{'id': 'i1', 'type': 'image', 'annotation': 'Secret'}]
        self.call('/stilla/api/boards/save', {'id': 'board-share', 'name': 'Portrait', 'items': items,
                                               'share_token': 'tok_1234567890', 'share_mode': 'comment'})
        self.call('/stilla/api/logout', {})
        st, r = self.call('/stilla/api/s/tok_1234567890')
        self.assertEqual(st, 200, r)
        self.assertEqual(r['board']['items'], [{'id': 'i1', 'type': 'image'}])
        self.assertEqual(self.call('/stilla/api/s/tok_1234567890/comment', {'author': 'Cliente', 'body': 'Superbe'})[0], 200)
        self.assertEqual(self.call('/stilla/api/s/tok_1234567890/approve', {'approved': True})[0], 200)
        r = self.call('/stilla/api/s/tok_1234567890')[1]['board']
        self.assertTrue(r['approved_at'])
        self.assertEqual([c['body'] for c in r['comments']], ['Superbe'])
        self.assertEqual(self.call('/stilla/api/s/pas-un-jeton')[0], 404)
        # The owner sees the comment and replies.
        self.call('/stilla/api/login', {'email': 'dan@example.com', 'password': 'motdepasse1'})
        self.assertEqual(self.call('/stilla/api/boards/board-share/reply', {'body': 'Merci'})[0], 200)
        bodies = [c['body'] for c in self.call('/stilla/api/boards/board-share/comments')[1]['comments']]
        self.assertEqual(bodies, ['Superbe', 'Merci'])
        # Read-only link: no comments.
        self.call('/stilla/api/boards/save', {'id': 'board-share', 'name': 'Portrait', 'items': items,
                                               'share_token': 'tok_1234567890', 'share_mode': 'read'})
        self.assertEqual(self.call('/stilla/api/s/tok_1234567890/comment', {'body': 'x'})[0], 403)

    def test_04_photos(self):
        self.signup('eve@example.com')
        png = (b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89'
               b'\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82')
        # Without the X-Stilla header a cross-site form could post: refused.
        r = self.url_open('/stilla/api/photos', files={'file': ('a.png', png, 'image/png')})
        self.assertEqual(r.status_code, 403)
        r = self.url_open('/stilla/api/photos', files={'file': ('a.png', png, 'image/png')}, headers={'X-Stilla': '1'})
        self.assertEqual(r.status_code, 200, r.text)
        ident = r.json()['id']
        self.assertTrue(ident.startswith('p/'))
        self.call('/stilla/api/logout', {})
        r = self.url_open('/stilla/photo/' + ident[2:])
        self.assertEqual((r.status_code, r.content), (200, png))
        self.assertEqual(r.headers['Content-Type'], 'image/png')
        r = self.url_open('/stilla/api/photos', files={'file': ('a.txt', b'hi', 'text/plain')}, headers={'X-Stilla': '1'})
        self.assertEqual(r.status_code, 401)

    def test_05_writes_need_json(self):
        self.signup('fay@example.com')
        r = self.url_open('/stilla/api/boards/save', data={'id': 'board-x', 'name': 'x'})
        self.assertEqual(r.status_code, 403)
        r = self.url_open('/stilla/api/logout', data={'a': '1'})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.call('/stilla/api/session')[1]['user']['email'], 'fay@example.com')

    def test_06_password_and_closed_signup(self):
        self.signup('gus@example.com')
        self.assertEqual(self.call('/stilla/api/password', {'old_password': 'faux', 'password': 'nouveau-mdp'})[0], 401)
        st, r = self.call('/stilla/api/password', {'old_password': 'motdepasse1', 'password': 'nouveau-mdp'})
        self.assertEqual(st, 200, r)
        self.assertEqual(self.call('/stilla/api/boards')[0], 200)
        self.call('/stilla/api/logout', {})
        self.assertEqual(self.call('/stilla/api/login', {'email': 'gus@example.com', 'password': 'nouveau-mdp'})[0], 200)
        self.call('/stilla/api/logout', {})
        # Reset never reveals whether an address exists.
        self.assertEqual(self.call('/stilla/api/reset', {'email': 'inconnu@example.com'})[0], 200)
        self.env['ir.config_parameter'].sudo().set_param('stilla.signup_open', '0')
        self.assertEqual(self.signup('hal@example.com')[0], 403)
        self.assertFalse(self.call('/stilla/api/session')[1]['signup_open'])

    def test_07_collaborate(self):
        self.signup('ida@example.com')
        self.call('/stilla/api/boards/save', {'id': 'board-col', 'name': 'Studio', 'items': [{'id': 'a'}],
                                               'share_token': 'tok_col_12345', 'share_mode': 'comment'})
        # Invite someone without an account: pending, email queued.
        st, r = self.call('/stilla/api/boards/board-col/members', {'email': 'Jo@Example.com'})
        self.assertEqual(st, 200, r)
        self.assertEqual(r['board']['members'], [{'email': 'jo@example.com', 'name': None, 'state': 'pending'}])
        mail = self.env['mail.mail'].sudo().search([('email_to', '=', 'jo@example.com')])
        self.assertEqual(len(mail), 1)
        self.assertIn('Créez votre compte', mail.body_html)
        self.assertEqual(self.call('/stilla/api/boards/board-col/members', {'email': 'jo@example.com'})[0], 409)
        self.call('/stilla/api/logout', {})
        # Signing up with that address brings the request to the app's notifications; nothing shows before accepting.
        self.signup('jo@example.com')
        self.assertEqual(self.call('/stilla/api/boards')[1]['boards'], [])
        self.assertEqual(self.call('/stilla/api/boards/board-col')[0], 404)
        st, r = self.call('/stilla/api/notifications')
        self.assertEqual(st, 200, r)
        self.assertEqual([(i['board_id'], i['board_name'], i['from']) for i in r['invitations']], [('board-col', 'Studio', 'Test')])
        self.assertEqual(r['answers'], [])
        st, r = self.call('/stilla/api/notifications/accept', {'id': r['invitations'][0]['id']})
        self.assertEqual(st, 200, r)
        self.assertEqual(r['board']['id'], 'board-col')
        self.assertEqual(self.call('/stilla/api/notifications')[1]['invitations'], [])
        boards = self.call('/stilla/api/boards')[1]['boards']
        self.assertEqual([(b['id'], b['role'], b['owner_name'], b['share_token']) for b in boards],
                         [('board-col', 'editor', 'Test', None)])
        v = boards[0]['version']
        # The collaborator edits the content, but not the sharing settings.
        st, r = self.call('/stilla/api/boards/save', {'id': 'board-col', 'name': 'Studio 2', 'items': [{'id': 'a'}, {'id': 'b'}],
                                                       'share_token': None, 'share_mode': 'read', 'base_version': v})
        self.assertEqual(st, 200, r)
        self.assertEqual(r['board']['version'], v + 1)
        board = self.env['stilla.board'].search([('key', '=', 'board-col')])
        self.assertEqual((board.name, board.share_token, board.share_mode), ('Studio 2', 'tok_col_12345', 'comment'))
        # An outdated save is refused with the current board, to merge.
        st, r = self.call('/stilla/api/boards/save', {'id': 'board-col', 'name': 'x', 'items': [], 'base_version': v})
        self.assertEqual(st, 409)
        self.assertEqual(r['board']['version'], v + 1)
        # Only the owner invites.
        self.assertEqual(self.call('/stilla/api/boards/board-col/members', {'email': 'kim@example.com'})[0], 403)
        # Discussion: the collaborator writes under their name; the client link sees it.
        st, r = self.call('/stilla/api/boards/board-col/reply', {'body': 'Je prends la lumière'})
        self.assertEqual(st, 200, r)
        self.assertEqual([(c['author'], c['from_owner']) for c in r['comments']], [('Test', True)])
        shared = self.call('/stilla/api/s/tok_col_12345')[1]['board']
        self.assertEqual([c['body'] for c in shared['comments']], ['Je prends la lumière'])
        # Leaving the board.
        self.assertEqual(self.call('/stilla/api/boards/delete', {'id': 'board-col'})[0], 200)
        self.assertTrue(board.exists())
        self.assertEqual(self.call('/stilla/api/boards')[1]['boards'], [])
        self.call('/stilla/api/logout', {})
        self.call('/stilla/api/login', {'email': 'ida@example.com', 'password': 'motdepasse1'})
        # Invite an existing account: a request in the app, no email; they can decline.
        mails = self.env['mail.mail'].sudo().search_count([('email_to', '=', 'jo@example.com')])
        r = self.call('/stilla/api/boards/board-col/members', {'email': 'jo@example.com'})[1]
        self.assertEqual(r['board']['members'][0]['state'], 'invited')
        self.assertEqual(self.env['mail.mail'].sudo().search_count([('email_to', '=', 'jo@example.com')]), mails)
        self.call('/stilla/api/logout', {})
        self.call('/stilla/api/login', {'email': 'jo@example.com', 'password': 'motdepasse1'})
        inv = self.call('/stilla/api/notifications')[1]['invitations']
        self.assertEqual(len(inv), 1)
        self.assertEqual(self.call('/stilla/api/notifications/decline', {'id': inv[0]['id']})[0], 200)
        self.assertEqual(self.call('/stilla/api/notifications/accept', {'id': inv[0]['id']})[0], 404)
        self.assertEqual(self.call('/stilla/api/boards')[1]['boards'], [])
        self.call('/stilla/api/logout', {})
        self.call('/stilla/api/login', {'email': 'ida@example.com', 'password': 'motdepasse1'})
        # The owner is told in the app, until they dismiss it.
        answers = self.call('/stilla/api/notifications')[1]['answers']
        self.assertEqual([(a['board_id'], a['who'], a['accepted']) for a in answers], [('board-col', 'Test', False)])
        self.call('/stilla/api/notifications/seen', {'ids': [a['id'] for a in answers]})
        self.assertEqual(self.call('/stilla/api/notifications')[1]['answers'], [])
        self.assertEqual(self.call('/stilla/api/boards/board-col')[1]['board']['members'][0]['state'], 'declined')
        # Declined: the owner may ask again; this time it is accepted.
        r = self.call('/stilla/api/boards/board-col/members', {'email': 'jo@example.com'})[1]
        self.assertEqual(r['board']['members'][0]['state'], 'invited')
        self.call('/stilla/api/logout', {})
        self.call('/stilla/api/login', {'email': 'jo@example.com', 'password': 'motdepasse1'})
        inv = self.call('/stilla/api/notifications')[1]['invitations']
        self.assertEqual(self.call('/stilla/api/notifications/accept', {'id': inv[0]['id']})[0], 200)
        self.assertEqual([b['id'] for b in self.call('/stilla/api/boards')[1]['boards']], ['board-col'])
        self.call('/stilla/api/logout', {})
        self.call('/stilla/api/login', {'email': 'ida@example.com', 'password': 'motdepasse1'})
        self.assertEqual([a['accepted'] for a in self.call('/stilla/api/notifications')[1]['answers']], [True])
        self.assertEqual(self.call('/stilla/api/boards/board-col')[1]['board']['members'][0]['state'], 'active')
        r = self.call('/stilla/api/boards/board-col/members/remove', {'email': 'jo@example.com'})[1]
        self.assertEqual(r['board']['members'], [])

    def test_08_remote_images_are_guarded(self):
        self.assertEqual(self.url_open('/stilla/api/photos/remote?url=http://example.com/a.jpg').status_code, 401)
        self.signup('lou@example.com')
        for url, status in (('file:///etc/passwd', 400), ('http://127.0.0.1:8069/web/login', 403),
                            ('http://10.0.0.1/a.jpg', 403), ('http://localhost/a.jpg', 403)):
            self.assertEqual(self.call('/stilla/api/photos/import', {'url': url})[0], status, url)
            self.assertEqual(self.url_open('/stilla/api/photos/remote?url=' + url).status_code, status, url)

    def test_09_video_call(self):
        self.signup('max@example.com')
        self.call('/stilla/api/boards/save', {'id': 'board-call', 'name': 'Shooting', 'items': [],
                                               'share_token': 'tok_call_1234', 'share_mode': 'comment'})
        st, r = self.call('/stilla/api/boards/board-call/call', {'announce': True})
        self.assertEqual(st, 200, r)
        board = self.env['stilla.board'].search([('key', '=', 'board-call')])
        channel = board.call_channel_id
        self.assertTrue(channel)
        self.assertEqual(channel.default_display_mode, 'video_full_screen')
        self.assertTrue(r['url'].endswith(channel.invitation_url))
        self.assertIn(board.owner_id.partner_id, channel.channel_member_ids.partner_id)
        comments = self.call('/stilla/api/boards/board-call/comments')[1]['comments']
        self.assertEqual([(c['kind'], c['body']) for c in comments], [('call', 'a lancé un appel vidéo')])
        # Same room every time; the client joins it from the link, as a guest.
        self.assertEqual(self.call('/stilla/api/boards/board-call/call', {})[1]['url'], r['url'])
        self.call('/stilla/api/logout', {})
        st, r2 = self.call('/stilla/api/s/tok_call_1234/call', {'author': 'Cliente'})
        self.assertEqual((st, r2['url']), (200, r['url']))
        self.assertEqual(self.url_open(channel.invitation_url).status_code, 200)

    def test_10_shoot_date(self):
        self.signup('date@example.com')
        st, r = self.call('/stilla/api/boards/save', {'id': 'board-date', 'name': 'Mode', 'items': [],
                                                       'shoot_date': '2027-01-12', 'share_token': 'tok_date123456'})
        self.assertEqual(st, 200, r)
        self.assertEqual(r['board']['shoot_date'], '2027-01-12')
        self.assertEqual(self.call('/stilla/api/s/tok_date123456')[1]['board']['shoot_date'], '2027-01-12')
        # Saving without the field keeps it; null removes it; garbage is refused.
        r = self.call('/stilla/api/boards/save', {'id': 'board-date', 'name': 'Mode', 'items': []})[1]
        self.assertEqual(r['board']['shoot_date'], '2027-01-12')
        self.assertEqual(self.call('/stilla/api/boards/save', {'id': 'board-date', 'name': 'Mode', 'items': [],
                                                                'shoot_date': 'demain'})[0], 400)
        r = self.call('/stilla/api/boards/save', {'id': 'board-date', 'name': 'Mode', 'items': [], 'shoot_date': None})[1]
        self.assertIsNone(r['board']['shoot_date'])

    def test_11_meeting(self):
        import datetime
        self.signup('meet@example.com')
        self.call('/stilla/api/boards/save', {'id': 'board-meet', 'name': 'Rencontre', 'items': [],
                                               'share_token': 'tok_meet123456', 'share_mode': 'comment'})
        start = (datetime.datetime.utcnow() + datetime.timedelta(days=3)).replace(microsecond=0)
        iso = start.isoformat() + 'Z'
        # In the past or too long: refused.
        past = (datetime.datetime.utcnow() - datetime.timedelta(days=1)).isoformat() + 'Z'
        self.assertEqual(self.call('/stilla/api/boards/board-meet/meeting', {'start': past, 'minutes': 60})[0], 400)
        self.assertEqual(self.call('/stilla/api/boards/board-meet/meeting', {'start': iso, 'minutes': 9999})[0], 400)
        st, r = self.call('/stilla/api/boards/board-meet/meeting', {'start': iso, 'minutes': 90, 'note': 'Essayage'})
        self.assertEqual(st, 200, r)
        m = r['comments'][-1]
        self.assertEqual((m['kind'], m['body'], m['meeting_minutes'], m['meeting_cancelled']), ('meeting', 'Essayage', 90, False))
        self.assertTrue(m['meeting_start'].startswith(start.isoformat()[:16]))
        rec = self.env['stilla.comment'].browse(m['id'])
        if 'calendar.event' in self.env:
            event = self.env['calendar.event'].browse(rec.calendar_event_ref)
            self.assertTrue(event.exists())
            self.assertIn(self.env['res.users'].search([('login', '=', 'meet@example.com')]).partner_id, event.partner_ids)
        # The client plans one too, through the link.
        self.call('/stilla/api/logout', {})
        self.assertEqual(self.call('/stilla/api/s/tok_meet123456/meeting', {'start': iso, 'minutes': 30, 'author': 'Cliente'})[0], 200)
        self.assertEqual(self.call('/stilla/api/s/tok_meet123456')[1]['board']['comments'][-1]['kind'], 'meeting')
        # The studio cancels the first one: gone from the agenda.
        self.call('/stilla/api/login', {'email': 'meet@example.com', 'password': 'motdepasse1'})
        r = self.call('/stilla/api/boards/board-meet/meeting/cancel', {'id': m['id']})[1]
        self.assertTrue([c for c in r['comments'] if c['id'] == m['id']][0]['meeting_cancelled'])
        if 'calendar.event' in self.env:
            self.assertFalse(self.env['calendar.event'].browse(rec.calendar_event_ref).exists())
