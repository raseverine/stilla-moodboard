def migrate(cr, version):
    """Collaborators who already had access before invitations had to be accepted keep it."""
    cr.execute("""
        UPDATE stilla_member
           SET answer = 'accepted', answered_at = write_date, answer_seen = TRUE, state = 'active'
         WHERE user_id IS NOT NULL
    """)
