"""Refresh content versions after edits, including worker imports and lazy templates."""
from pathlib import Path
import hashlib
import re

root = Path(__file__).resolve().parents[1]
def digest(path):
    return hashlib.sha256((root / path).read_bytes()).hexdigest()[:12]

def rewrite(path, transform):
    file = root / path
    file.write_text(transform(file.read_text()))

locale = hashlib.sha256(b''.join((root / f'locales/{lang}.json').read_bytes()
    for lang in ['en', 'es', 'fr'])).hexdigest()[:12]
rewrite('scripts/translation.js', lambda text: re.sub(r'const LOCALE_VERSION = "[^"]+";',
    f'const LOCALE_VERSION = "{locale}";', text))
rewrite('scripts/dataload.js', lambda text: re.sub(r"data/audit-overrides.json(?:\?v=[^']+)?",
    'data/audit-overrides.json?v=' + digest('data/audit-overrides.json'), text))
rewrite('scripts/dataload.js', lambda text: re.sub(r"data/plus-move-projections.json(?:\?v=[^']+)?",
    'data/plus-move-projections.json?v=' + digest('data/plus-move-projections.json'), text))
rewrite('scripts/dataload.js', lambda text: re.sub(r"data/catch-xl-profiles.json(?:\?v=[^']+)?",
    'data/catch-xl-profiles.json?v=' + digest('data/catch-xl-profiles.json'), text))
def versions(text, paths):
    for path in paths:
        text = re.sub(re.escape(path) + r'''(?:\?v=[^'"\s]+)?''',
            path + '?v=' + digest('scripts/' + path), text)
    return text
rewrite('scripts/raid-leaderboard-worker.js', lambda text: versions(text,
    ['pokemon_enums.js', 'settings.js', 'data-rules.js', 'catch-xl.js', 'pokemon_utils.js', 'calc.js']))
rewrite('scripts/raid-leaderboard.js', lambda text: re.sub(r"raid-leaderboard-worker.js\?v=[^']+",
    'raid-leaderboard-worker.js?v=' + digest('scripts/raid-leaderboard-worker.js'), text))
def template_versions(text):
    for name in ['pokedex', 'rankings', 'raid-leaderboard', 'boss-list', 'gbl', 'data-audit', 'faq', 'about']:
        path = 'templates/' + name + '.html'
        text = re.sub(re.escape(path) + r"(?:\?v=[^']+)?", path + '?v=' + digest(path), text)
    return text
rewrite('index.js', template_versions)

def module_versions(file, paths):
    def update(text):
        for path in paths:
            relative = Path(file).parent if path.startswith('./') else Path()
            version = digest(relative / path)
            text = re.sub(re.escape(path) + r"(?:\?v=[0-9a-f]+)?(?=')", path + '?v=' + version, text)
        return text
    rewrite(file, update)

# Version dependencies before their importers, including the module worker.
module_versions('scripts/gbl/planner.js', ['./iv.js'])
module_versions('scripts/gbl/worker.js', ['./planner.js'])
module_versions('scripts/gbl/page.js', ['./filters.js', './iv.js', './planner.js', './copy.js',
    './worker.js', 'data/gbl.json'])
module_versions('index.js', ['./scripts/gbl/page.js'])

def asset_versions(text, paths, directory=''):
    for path in paths:
        text = re.sub(re.escape(path) + r'(?:\?v=[^"]+)?', path + '?v=' + digest(directory + path), text)
    return text

icons = ['web-app-manifest-192x192.png', 'web-app-manifest-512x512.png']
rewrite('res/site.webmanifest', lambda text: asset_versions(text, icons, 'res/'))

def entry_versions(text):
    paths = ['scripts/' + name + '.js' for name in ['dataload', 'translation', 'settings', 'pokemon_enums', 'pokemon-sprites',
        'data-rules', 'catch-xl', 'plus-projections', 'dialogs', 'moves', 'pokemon_utils', 'calc', 'pokedex', 'rankings', 'raid-points',
        'data-audit', 'raid-leaderboard', 'boss-list']]
    paths += ['index.js', 'imgs/palkia-origin.png', 'res/favicon-96x96.png', 'res/favicon.ico',
        'res/apple-touch-icon.png', 'res/site.webmanifest']
    paths += ['styles/' + name + '.css' for name in ['style', 'darkmode', 'mobile', 'switch', 'togglebutton',
        'autocomplete', 'raid-leaderboard', 'data-audit', 'boss-list', 'gbl']]
    text = asset_versions(text, paths)
    return re.sub(r'locales/en.json\?v=[^"]+', 'locales/en.json?v=' + locale, text)
rewrite('index.html', entry_versions)
