{
    'name': 'Stilla — mood boards',
    'version': '19.0.1.1.0',
    'summary': "Backend de l'app Stilla (inspiration.biinome.app) : tableaux, photos, commentaires, lien client, comptes",
    'category': 'Productivity',
    'author': 'BiiNÔME',
    'license': 'LGPL-3',
    'depends': ['base', 'web', 'mail', 'portal', 'auth_signup'],
    'data': [
        'security/stilla_security.xml',
        'security/ir.model.access.csv',
        'data/config_parameter.xml',
        'views/stilla_views.xml',
    ],
    'installable': True,
    'application': True,
}
