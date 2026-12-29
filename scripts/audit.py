"""CrossSafe countermeasure-workbench audit (Playwright, sync API, real headless Chromium).

Serves the repo like GitHub Pages at /CrossSafe/ and exercises section#cross at 1440x900 and
390x844. Same network rule as tests/e2e.py: same-origin requests go through; every non-local
request (unpkg Leaflet, OSM tiles) is aborted before it leaves the machine - the app is designed
to degrade gracefully offline (B3 behaviour), so the workbench must still be fully functional.
Any request that escapes the allow-list fails the audit.

Checks per viewport: ready, zero console/page errors, no horizontal overflow, controls and
presets render, results table + chips, SVG chart + deficit zone, countermeasure presets,
budget optimizer, self-test runner, signed JSON/CSV/Markdown downloads, replay verification of
the signed file, tamper rejection, #cross=v1 hash round-trip, and lang="en" marking under ?lang=es.

One line per check; a skip is never a pass. Exit 1 on any failure.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8642
ORIGIN = f'http://127.0.0.1:{PORT}'
URL = f'{ORIGIN}/CrossSafe/'

passed, failed = [], []


def install_net(context):
    """Abort every non-local request before it leaves; record what was attempted."""
    rec = {'outside': [], 'succeeded': []}

    def handler(route):
        u = route.request.url
        host = urllib.parse.urlsplit(u).hostname
        if host in ('127.0.0.1', 'localhost'):
            return route.continue_()
        rec['outside'].append(u)
        return route.abort('blockedbyclient')

    def on_response(r):
        host = urllib.parse.urlsplit(r.url).hostname
        if host not in ('127.0.0.1', 'localhost'):
            rec['succeeded'].append(r.url)

    context.route('**/*', handler)
    context.on('response', on_response)
    return rec


class Watch:
    def __init__(self, page):
        self.errors = []

        def on_console(m):
            if m.type != 'error':
                return
            # 'Failed to load resource' for an outside URL we aborted on purpose is not an app error;
            # genuine same-origin failures are still caught by requestfailed/HTTP>=400 below.
            if 'Failed to load resource' in m.text or 'ERR_BLOCKED_BY_CLIENT' in m.text:
                return
            self.errors.append('console: ' + m.text)
        page.on('console', on_console)
        page.on('pageerror', lambda e: self.errors.append('pageerror: ' + str(e)))
        page.on('requestfailed', lambda r: self.errors.append(f'requestfailed: {r.url}')
                if r.url.startswith(ORIGIN) else None)
        page.on('response', lambda r: self.errors.append(f'HTTP {r.status}: {r.url}')
                if r.status >= 400 and r.url.startswith(ORIGIN) else None)


def check(name, ok, detail='', measured=''):
    if ok:
        passed.append(name)
        print(f'  PASS {name}' + (f'  [{measured}]' if measured else ''))
    else:
        failed.append(name)
        print(f'  FAIL {name} -> {detail}')


def ready(page):
    page.wait_for_selector('main#app[data-state="ready"], main#app[data-state="error"]', timeout=10_000)
    if page.get_attribute('main#app', 'data-state') == 'error':
        raise AssertionError('data-state=error: ' + (page.text_content('#load-error') or '').strip())


def run_checks(tag, context, rec):
    page = context.new_page()
    w = Watch(page)
    page.goto(URL, wait_until='load')
    ready(page)
    page.wait_for_selector('#cx-results .cx-table', timeout=5_000)

    check(f'{tag} ready + #cross workbench painted', True,
          measured='table ' + str(page.locator('#cx-results .cx-table tbody tr').count()) + ' rows')

    check(f'{tag} zero console errors / page errors / failed local requests',
          not w.errors, '; '.join(w.errors[:3]),
          measured=f'{len(w.errors)} errors')

    ov = page.evaluate('() => document.documentElement.scrollWidth - document.documentElement.clientWidth')
    check(f'{tag} no horizontal overflow', ov <= 0, f'scrollWidth-clientWidth={ov}px',
          measured=f'{ov}px')

    # Controls: 8 inputs + 5 countermeasure checkboxes + working selects.
    c = page.evaluate("""() => ({
      nums: [...document.querySelectorAll('#cx-controls input[type="number"]')].length,
      sel: [...document.querySelectorAll('#cx-controls select')].length,
      surf: document.querySelectorAll('#cx-surf option').length,
      walk: document.querySelectorAll('#cx-walk option').length,
      boxes: document.querySelectorAll('#cx-measures input[type="checkbox"]').length,
      chips: document.querySelectorAll('#cx-results .cx-chip').length,
      pkg: (document.querySelector('#cx-results .cx-package')||{}).textContent || '' })""")
    check(f'{tag} controls + presets render (6 numbers, 2 selects, 5 measures)',
          c['nums'] == 6 and c['sel'] == 2 and c['surf'] == 3 and c['walk'] == 2 and c['boxes'] == 5,
          json.dumps(c))

    # SVG chart: both panels, SSD curve, sight line, deficit zone (default 300 ft < 359 ft @45mph).
    svg = page.evaluate("""() => ({
      svgs: document.querySelectorAll('#cx-chart svg').length,
      curves: document.querySelectorAll('#cx-chart path.cx-curve').length,
      sight: document.querySelectorAll('#cx-chart line.cx-sight').length,
      zone: document.querySelectorAll('#cx-chart .cx-deficit-zone').length,
      title: !!document.getElementById('cx-chart-title'),
      desc: !!document.getElementById('cx-chart-desc'),
      texts: document.querySelectorAll('#cx-chart text').length })""")
    check(f'{tag} SVG chart: 2 panels, SSD+risk curves, sight line, deficit zone',
          svg['svgs'] == 1 and svg['curves'] >= 2 and svg['sight'] >= 1 and svg['zone'] == 1
          and svg['title'] and svg['desc'], json.dumps(svg))

    # Preset: tick refuge + RRFB -> combined CMF 0.68*0.53 = 0.3604 shown in chips.
    page.locator('#cxm-refuge').check()
    page.locator('#cxm-rrfb').check()
    page.wait_for_selector('#cx-results .cx-chip')
    chip0 = page.locator('#cx-results .cx-chip').first.text_content()
    check(f'{tag} countermeasure presets: refuge+RRFB -> combined CMF 0.3604',
          '0.3604' in chip0, chip0)

    # Hash bookmarking: the URL now carries the selection.
    h0 = page.evaluate('() => location.hash')
    check(f'{tag} #cross=v1 hash updates with state', h0.startswith('#cross=v1&') and 'sel=refuge,rrfb' in h0,
          h0)

    # Optimizer: Best package under budget ($50k default).
    page.click('#cx-opt')
    opt = page.evaluate("""() => ({
      status: document.getElementById('cx-status').textContent,
      checked: [...document.querySelectorAll('#cx-measures input:checked')].map(x => x.dataset.id) })""")
    check(f'{tag} budget optimizer picks a real affordable package',
          len(opt['checked']) >= 1 and 'Best package' in opt['status'],
          f"{opt['checked']} :: {opt['status'][:80]}")
    h = page.evaluate('() => location.hash')  # bookmark AFTER the optimizer, for the reload check

    # Self-tests run in the live page.
    page.click('#cx-selftest')
    page.wait_for_selector('#cx-selftest-box:not([hidden]) #cx-selftest-list li', timeout=10_000)
    st = page.evaluate("""() => ({
      summary: document.getElementById('cx-selftest-summary').textContent,
      state: document.getElementById('cx-selftest-summary').getAttribute('data-state'),
      rows: document.querySelectorAll('#cx-selftest-list li').length,
      bad: document.querySelectorAll('#cx-selftest-list li[data-state="fail"]').length })""")
    check(f'{tag} in-page self-tests all pass', st['state'] == 'pass' and st['bad'] == 0,
          f"{st['summary']} (fail rows {st['bad']})", measured=st['summary'])

    # Signed JSON export -> download, parse the integrity envelope.
    tmp = tempfile.mkdtemp(prefix='cx-audit-')
    signed_path = None
    with page.expect_download(timeout=5_000) as dlinfo:
        page.click('#cx-brief-json')
    signed_path = os.path.join(tmp, 'brief.json')
    dlinfo.value.save_as(signed_path)
    doc = json.load(open(signed_path))
    iv = doc.get('integrity', {})
    check(f'{tag} signed JSON export downloads with sha256 integrity envelope',
          iv.get('algo') == 'sha256' and bool(re.fullmatch(r'[0-9a-f]{64}', iv.get('value', '')))
          and doc.get('payload', {}).get('tool') == 'crosssafe-countermeasure-workbench',
          json.dumps({k: doc.get(k) for k in ('integrity',)}))

    # Replay verification: upload the very file we downloaded -> Signature verified.
    page.set_input_files('#cx-file', signed_path)
    page.wait_for_function("/verified|FAILED/.test(document.getElementById('cx-status').textContent)")
    v = page.text_content('#cx-status')
    check(f'{tag} replay verify: downloaded signed brief verifies in-page',
          v.startswith('Signature verified'), v[:120])

    # Tamper: flip one digit inside the payload -> Verification FAILED.
    raw = open(signed_path).read()
    i = raw.index('"cost_usd"')
    pos = i + 10 if i > 0 else len(raw) // 2
    ch = raw[pos]
    tampered = raw[:pos] + ('1' if ch == '0' else '0') + raw[pos + 1:]
    bad_path = os.path.join(tmp, 'tampered.json')
    open(bad_path, 'w').write(tampered)
    page.set_input_files('#cx-file', bad_path)
    page.wait_for_function("document.getElementById('cx-status').textContent.includes('FAILED') || "
                           "document.getElementById('cx-status').textContent.includes('verified')")
    v2 = page.text_content('#cx-status')
    check(f'{tag} tamper: 1-char edit in payload -> Verification FAILED',
          v2.startswith('Verification FAILED'), v2[:120])

    # Built-in tamper demo button.
    page.click('#cx-tamper')
    v3 = page.text_content('#cx-status')
    check(f'{tag} tamper-check demo reports the expected failure',
          'verification failed as expected' in v3, v3[:140])

    # Markdown + CSV downloads.
    names = {}
    for btn, want in [('#cx-brief-md', 'crosssafe-engineering-brief.md'),
                      ('#cx-brief-csv', 'crosssafe-engineering-brief.csv')]:
        with page.expect_download(timeout=5_000) as di:
            page.click(btn)
        names[want] = di.value
        di.value.save_as(os.path.join(tmp, want))
    md = open(os.path.join(tmp, 'crosssafe-engineering-brief.md'), encoding='utf-8').read()
    csv = open(os.path.join(tmp, 'crosssafe-engineering-brief.csv'), 'rb').read().decode('utf-8')
    check(f'{tag} Markdown + CSV exports download with disclosures + CRLF table',
          'SHA-256:' in md and 'Planning-level screening estimates only' in md
          and csv.startswith('section,id,name,cmf') and csv.endswith('\r\n'),
          f'md {len(md)}B csv {len(csv)}B')

    # Hash restore: reload with the bookmarked hash -> same state repainted.
    page.goto(URL + h, wait_until='load')
    ready(page)
    page.wait_for_selector('#cx-results .cx-table', timeout=5_000)
    restored = page.evaluate("""() => ({
      mph: document.getElementById('cx-mph').value,
      checked: [...document.querySelectorAll('#cx-measures input:checked')].map(x => x.dataset.id) })""")
    check(f'{tag} #cross= bookmark restores the identical analysis on reload',
          restored['checked'] == opt['checked'],
          f"restored {restored['checked']} mph={restored['mph']} vs {opt['checked']}")

    # Final console/page-error sweep for this viewport.
    check(f'{tag} still zero console/page errors after full exercise',
          not w.errors, '; '.join(w.errors[:3]))
    page.close()


def run_es_check(browser):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    rec = install_net(ctx)
    page = ctx.new_page()
    w = Watch(page)
    page.goto(URL + '?lang=es', wait_until='load')
    ready(page)
    lang = page.get_attribute('#cross', 'lang')
    check('ES page: #cross marked lang="en" (English-only section)', lang == 'en', f'lang={lang!r}')
    check('ES page: zero console/page errors', not w.errors, '; '.join(w.errors[:3]))
    page.close()
    ctx.close()


def main():
    import socket
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    global PORT, ORIGIN, URL
    PORT, ORIGIN, URL = port, f'http://127.0.0.1:{port}', f'http://127.0.0.1:{port}/CrossSafe/'

    parent = os.path.dirname(ROOT.rstrip(os.sep))
    link = os.path.join(parent, 'CrossSafe')
    created = False
    if not os.path.exists(link):
        os.symlink(ROOT, link)
        created = True
    server = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'],
                              cwd=parent, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(URL + 'index.html', timeout=1).read(1)
                break
            except Exception:
                import time; time.sleep(0.1)
        else:
            print('audit server did not start'); return 1

        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None)
            all_outside = []
            for wdt, hgt in [(1440, 900), (390, 844)]:
                ctx = browser.new_context(viewport={'width': wdt, 'height': hgt},
                                          accept_downloads=True)
                rec = install_net(ctx)
                tag = f'CX {wdt}x{hgt}'
                try:
                    run_checks(tag, ctx, rec)
                except Exception as e:  # noqa: BLE001
                    check(f'{tag} run', False, f'{type(e).__name__}: {str(e).splitlines()[0]}')
                finally:
                    ctx.close()
                all_outside.extend(rec['outside'])
                check(f'{tag} zero external requests reached any server',
                      not rec['succeeded'], '; '.join(rec['succeeded'][:3]),
                      measured=f"{len(rec['outside'])} attempted (all aborted before leaving): "
                               + (urllib.parse.urlsplit(rec['outside'][0]).hostname if rec['outside'] else 'none'))
            run_es_check(browser)
            browser.close()
    finally:
        server.terminate()
        if created:
            os.unlink(link)

    print(f'\nAudit: {len(passed)} checks passed, {len(failed)} failed')
    if failed:
        for f in failed:
            print('  FAILED:', f)
        return 1
    return 0


if __name__ == '__main__':
    import urllib.request
    sys.exit(main())
