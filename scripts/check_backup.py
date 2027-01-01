"""Exercise backup validation and recovery in a temporary browser profile. No remote pages."""
from pathlib import Path
import json
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
target = sys.argv[1] if len(sys.argv) > 1 else 'chrome'
assert target in ('chrome', 'edge')
ext = ROOT / '.output' / f'{target}-mv3'
assert (ext / 'manifest.json').exists()
args = [f'--disable-extensions-except={ext}', f'--load-extension={ext}',
        '--disable-gpu', '--no-first-run', '--disable-background-networking']


def start():
    ctx = p.chromium.launch_persistent_context(
        tmp, headless=True, channel='msedge' if target == 'edge' else 'chromium', args=args)
    ctx.set_default_timeout(9000)
    worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    opts = ctx.new_page()
    opts.goto(worker.url.rsplit('/', 1)[0] + '/options.html#backup')
    opts.get_by_text('下载 JSON 备份').wait_for()
    opts.get_by_text('导出学习备份（JSON）', exact=True).wait_for()
    content = opts.locator('main').inner_text().lower()
    assert 'v1' not in content and 'v2' not in content
    return ctx, opts


def export():
    with page.expect_download() as download:
        page.get_by_text('下载 JSON 备份').click()
    raw = download.value.path().read_text(encoding='utf-8-sig')
    assert 'test-sentinel' not in raw and 'test.invalid' not in raw
    payload = json.loads(raw)
    assert payload['schemaVersion'] == 2
    return payload


def upload(payload):
    page.locator('input[type=file]').set_input_files(
        {'name': 'test.json', 'mimeType': 'application/json', 'buffer': json.dumps(payload).encode()})


def restore(replace=False):
    if replace:
        page.get_by_label('覆盖本机收藏、熟词表和学习记录').check()
    button = page.get_by_text('确认覆盖' if replace else '合并并恢复', exact=True)
    button.click()
    button.wait_for(state='hidden')


with TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as p:
    ctx, page = start()
    print('Running', target, ctx.browser.version)
    page.evaluate("""() => chrome.storage.local.set({
        tubelex_settings_v1: {ai: {enabled:false, apiKey:'test-sentinel', baseUrl:'https://test.invalid', model:'demo'}}
    })""")
    empty = export()
    assert empty['settings']['floatingScale'] == 100
    incoming = dict(empty, settings={**empty['settings'], 'theme': 'dark', 'floatingScale': 125}, knownWords=['apple'], savedWords=[
        dict(lemma='figure out', savedAt=1000, translation='弄明白', videoId='sample',
             videoTitle='Practice', sentence='I figured it out.', timestampSec=15)])
    upload(dict(incoming, schemaVersion=1))
    page.get_by_text('不支持此备份格式', exact=False).wait_for()
    assert not page.get_by_text('合并并恢复').count()
    assert not page.get_by_text('预览副本', exact=True).count()
    unchanged = export()
    for key in ('knownWords', 'savedWords', 'settings', 'learning'):
        assert unchanged[key] == empty[key], key
    upload(incoming)
    restore()
    saved = export()
    assert saved['settings']['floatingScale'] == 125
    assert saved['settings']['theme'] == 'dark' and saved['knownWords'] == ['apple']
    assert saved['savedWords'][0]['contexts'][0]['videoId'] == 'sample'
    saved['learning']['events'] = [dict(id='example', at=1734870000000, lemma='figure out', action='good')]
    upload(saved)
    restore()
    upload(dict(empty, settings=saved['settings'], knownWords=['pear']))
    restore()
    upload(dict(saved, knownWords=[False]))
    page.get_by_text('备份数据不完整或无效', exact=False).wait_for()
    assert not page.get_by_text('合并并恢复').count()
    before = export()
    assert before['knownWords'] == ['apple', 'pear']
    assert before['savedWords'] == saved['savedWords']
    assert before['learning'] == saved['learning']
    previous_settings = dict(empty['settings'])
    del previous_settings['floatingScale']
    upload(dict(empty, settings=previous_settings))
    restore(replace=True)
    replaced = export()
    for key in ('knownWords', 'savedWords', 'settings', 'learning'):
        assert replaced[key] == empty[key], key
    ctx.close()

    ctx, page = start()
    page.get_by_text('预览副本', exact=True).click()
    restore(replace=True)
    after = export()
    for key in ('knownWords', 'savedWords', 'settings', 'learning'):
        assert before[key] == after[key], key
    assert page.evaluate("async () => (await chrome.storage.local.get('tubelex_settings_v1')).tubelex_settings_v1.ai.apiKey === 'test-sentinel'")
    page.on('dialog', lambda dialog: dialog.accept())
    page.get_by_text('删除副本', exact=True).click()
    page.get_by_text('预览副本', exact=True).wait_for(state='hidden')
    assert export()['learning'] == before['learning']
    ctx.close()
    print('PASS: format rejection, merge, validation, replace, redaction, restart, recovery, deletion')
