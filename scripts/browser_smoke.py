"""Local end-to-end checks with an isolated Playwright profile and synthetic YouTube routes."""
from pathlib import Path
import sys, json, struct
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright
sys.stdout.reconfigure(encoding='utf-8')
root=Path(__file__).resolve().parents[1]
target=sys.argv[1] if len(sys.argv)>1 else 'chrome'
ext=root/'.output'/f'{target}-mv3'
assert (ext/'manifest.json').exists(), f'Build {target} first'
with TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as p:
    args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}','--disable-gpu','--no-first-run','--disable-background-networking']
    print('starting',flush=True)
    ctx=p.chromium.launch_persistent_context(tmp, headless=True,channel='msedge' if target=='edge' else 'chromium',args=args,timeout=12000)
    ctx.set_default_timeout(6500)
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker',timeout=10000)
    base=sw.url.rsplit('/',1)[0]
    print('ready',ctx.browser.version,flush=True)
    errors=[]
    def create():
        page=ctx.new_page()
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda msg: print('ERROR',msg.text[:300]) if msg.type=='error' and '503' not in msg.text else None)
        return page

    # Extremely low sample rate remains valid in Chromium PCM. Serve only requested byte ranges.
    size=7500*8000
    wav=struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',size+36,b'WAVE',b'fmt ',16,1,1,8000,8000,1,8,b'data',size)
    def handle(route):
        url=route.request.url
        if url.endswith('study.wav'):
            header=route.request.headers.get('range','bytes=0-')
            start=int(header.split('=')[1].split('-')[0])
            end=min(size+43,start+2**19-1)
            payload=wav[start:] if start<44 else b''
            route.fulfill(status=206,content_type='audio/wav',headers={'Accept-Ranges':'bytes','Content-Range':f'bytes {start}-{end}/{size+44}'},body=payload+bytes([128])*(end-start+1-len(payload)))
        elif '/watch?' in url:
            route.fulfill(content_type='text/html',body="""<!doctype html><html><head><meta charset="UTF-8"></head>
            <body style="display:grid;grid-template-columns:1fr 400px;gap:20px">
            <div id="movie_player" style="width:100%;height:490px;background:#272833;position:relative"><video class="html5-main-video"></video></div>
            <div id="secondary-inner"><div id="related"></div></div>
            <script>
            const player=document.getElementById('movie_player');
            player.getPlayerResponse=()=>{const id=new URL(location.href).searchParams.get('v');return {videoDetails:{videoId:id,title:'TubeLex test'},captions:{playerCaptionsTracklistRenderer:{captionTracks:id==='none'?[]:[{languageCode:'en',kind:id==='auto'?'asr':'',baseUrl:'https://www.youtube.com/api/timedtext?v='+id+'&lang=en'}]}}}};
            document.querySelector('video').src='https://www.youtube.com/study.wav';
            window.route=id=>{history.pushState({},'','/watch?v='+id);window.dispatchEvent(new Event('yt-navigate-finish'))};
            </script></body></html>""")
        elif '/api/timedtext' in url:
            if 'v=network' in url:
                route.fulfill(status=503,body='')
                return
            if 'v=empty' in url:
                route.fulfill(status=200,body='')
                return
            if 'v=format' in url:
                route.fulfill(status=200,body='invalid')
                return
            if 'v=bad' in url:
                route.fulfill(body='{"events":[{}]}',content_type='application/json')
                return
            n=1850 if 'v=long' in url else 3
            lines=['We figured out the problem.','We need to mitigate risks.','They ran out of time.']
            route.fulfill(content_type='application/json',body=json.dumps({'events':[{'tStartMs':i*4000+1000,'dDurationMs':3000,'segs':[{'utf8':lines[i%3]}]} for i in range(n)]}))
        else: route.abort()
    page=create()
    page.route('https://www.youtube.com/**',handle)
    page.goto('https://www.youtube.com/watch?v=long')
    panel=page.locator('#tubelex-sidebar-host')
    panel.locator('[data-row]').first.wait_for(timeout=9000)
    page.screenshot(path=root/'.output'/f'{target}-watch.png')

    print('Preview:',panel.locator('[data-row]').count())
    first=panel.locator('[data-row="figure out"]')
    page.wait_for_function("document.querySelector('video').duration>7200")
    video=page.locator('video')
    def check_jump(button,expected):
        video.evaluate("""v => {
            v.pause();
            window.jump = null;
            v.addEventListener('seeking', () => { window.jump = v.currentTime }, {once:true});
        }""")
        button.click()
        page.wait_for_function("window.jump!==null && !document.querySelector('video').seeking && !document.querySelector('video').paused")
        video.evaluate("v=>v.pause()")
        actual=page.evaluate('window.jump')
        assert abs(actual-expected)<.035,(actual,expected)
    check_jump(first.locator('[title="跳转到视频此处"]'),1.217)
    first.locator('[title="收藏到生词本"]').click()
    first.locator('[title="移出生词本"]').wait_for()
    check_jump(first.locator('[title="点击切换该词在片中的下一处出现"]'),13.217)
    check_jump(first.locator('button').filter(has_text='We figured out the problem.'),13.217)
    check_jump(first.locator('[title="点击切换该词在片中的下一处出现"]'),25.217)
    first.locator('[title="标为已掌握"]').click()
    panel.get_by_text('撤销',exact=True).first.click()
    first.wait_for()
    panel.get_by_text('常用短语',exact=False).first.click()
    print('Phrases:',panel.locator('[data-row]').count())
    panel.get_by_text('全部命中',exact=False).first.click()
    print('All:',panel.locator('[data-row]').count())
    panel.get_by_text('随播时间轴',exact=True).click()
    for seconds, start in [(7202,7201217), (6,5825), (7202,7201217)]:
        video.evaluate("(v,t)=>v.currentTime=t",seconds)
        page.wait_for_function("!document.querySelector('video').seeking")
        row=panel.locator(f'[data-row*="@{start}@"]')
        row.get_by_text('正在播放',exact=True).wait_for()
        page.wait_for_function("""el => {
            const top = el.getBoundingClientRect().top - el.parentElement.getBoundingClientRect().top;
            return Math.abs(top - 52) < 2;
        }""",arg=row.element_handle())
        assert not panel.get_by_text('回到当前进度',exact=True).count()
    print('Card jumps and long-distance timeline follow OK')
    player=page.locator('#tubelex-floating-host')
    print('floating:',player.locator('div').first.text_content()[:100])
    assert 'figure out' in player.locator('div').first.text_content()
    # Scale from either surface without resetting the paused card or its position.
    panel.get_by_title('生词筛选设置',exact=True).click()
    panel.locator('summary').filter(has_text='悬浮词卡').click()
    quick_scale=panel.get_by_label('词卡大小',exact=True)
    settings_page=create()
    settings_page.goto(base+'/options.html#settings')
    scale=settings_page.get_by_label('词卡大小',exact=True)
    preview=settings_page.locator('.tl-pill')
    pill=player.locator('button.tl-pill').first
    expect(scale).to_have_value('100')
    expect(quick_scale).to_have_value('100')
    for slider, key, percent in [(scale,'Home',75),(quick_scale,'End',150)]:
        slider.press(key)
        for card in (preview,pill):
            expect(card).to_have_css('height', f'{30*percent/100:g}px')
        expect(scale).to_have_value(str(percent))
        expect(quick_scale).to_have_value(str(percent))
    settings_page.reload()
    expect(scale).to_have_value('150')
    scale.fill('100')
    expect(pill).to_have_css('height','30px')
    expect(quick_scale).to_have_value('100')
    settings_page.close()
    panel.get_by_title('生词筛选设置',exact=True).click()
    print('Card size, preview and persistence OK')
    page.locator('#movie_player').evaluate("el=>el.classList.add('ad-showing')")
    page.evaluate("document.querySelector('video').play()")
    page.wait_for_timeout(600)
    assert not player.locator('div').first.text_content()
    page.locator('#movie_player').evaluate("el=>el.classList.remove('ad-showing')")
    page.evaluate("document.querySelector('video').pause()")
    page.evaluate("document.querySelector('video').currentTime=7202")
    page.wait_for_function("!document.querySelector('video').seeking")
    panel.get_by_label("原句倍速").select_option('2')
    panel.get_by_text('下一句',exact=True).click()
    page.wait_for_function("document.querySelector('video').currentTime>=7205")
    panel.get_by_text('上一句',exact=True).click()
    page.wait_for_function("document.querySelector('video').currentTime<7204")
    panel.get_by_label("原句遍数").select_option('2')
    panel.get_by_text('重播本句',exact=True).click()
    page.wait_for_function("document.querySelector('video').paused && document.querySelector('video').currentTime>7203.8")
    assert page.evaluate("document.querySelector('video').playbackRate") == 1
    page.locator('#movie_player').evaluate("el=>el.style.width='95vw'")
    page.wait_for_timeout(200)
    assert player.is_visible()
    page.locator('#movie_player').evaluate("el=>el.style.width='100%'")
    page.evaluate("document.querySelector('video').playbackRate=2")
    page.evaluate("document.querySelector('video').play()")
    page.wait_for_timeout(220)
    page.locator('#movie_player').evaluate("el=>el.requestFullscreen()")
    page.wait_for_timeout(400)
    assert page.evaluate("document.fullscreenElement.id")=='movie_player'
    page.evaluate("document.exitFullscreen()")
    page.evaluate("document.querySelector('video').pause()")
    page.evaluate("document.querySelector('video').dispatchEvent(new Event('ended'))")
    panel.get_by_text('本片学习总结').wait_for()
    page.evaluate("window.route('none')")
    panel.get_by_text('本视频暂无英文字幕',exact=False).wait_for()
    page.evaluate("window.route('bad')")
    panel.get_by_text('字幕轨道没有可读内容',exact=False).wait_for()
    for key,label in [('network','暂未能读取'),('empty','返回空内容'),('format','字幕格式未能解析'),('auto','ASR')]:
        page.evaluate("id=>window.route(id)",key)
        panel.get_by_text(label,exact=False).first.wait_for()
    page.evaluate("window.route('none');window.route('bad');window.route('short')")
    panel.locator('[data-row]').first.wait_for()
    opts=create()
    opts.goto(base+'/options.html')
    opts.wait_for_timeout(400)
    data=opts.evaluate("chrome.storage.local.get(null)")
    assert len(data['tubelex_saved_words_v1'])==1 and not data['tubelex_known_words_v1']
    print('saved:',data['tubelex_saved_words_v1'][0]['lemma'],len(data['tubelex_saved_words_v1'][0]['contexts']))
    assert len(data['tubelex_saved_words_v1'][0]['contexts'])>=2
    opts.screenshot(path=root/'.output'/f'{target}-overview.png',full_page=True)
    opts.get_by_text('开始今日练习').click()
    opts.get_by_text('原句 / 短语填空').click()
    assert '____' in opts.locator('blockquote').inner_text()
    opts.get_by_text("听原声猜词").click()
    opts.get_by_label('播放速度').select_option('1.5')
    opts.get_by_text("播放原句",exact=True).click()
    opts.get_by_text("已在 YouTube 定位原句").wait_for()
    page.wait_for_function("document.querySelector('video').currentTime<5 && document.querySelector('video').playbackRate===1.5")
    page.wait_for_function("document.querySelector('video').paused")
    for grade in ['忘记了','记得']:
        opts.get_by_text('查看答案 · 空格').click()
        opts.get_by_text(grade,exact=False).first.click()
    opts.get_by_text('本轮练习完成').wait_for()
    opts.get_by_text('返回',exact=True).click()
    pop=create()
    pop.goto(base+'/popup.html')
    pop.get_by_text('今日已学 1',exact=False).wait_for()
    print('review and popup OK')
    opts.get_by_text("备份与导出",exact=True).click()
    # A sentinel value on this temporary profile must stay local.
    opts.evaluate("""() => chrome.storage.local.set({tubelex_settings_v1:{ai:{enabled:false,apiKey:'test-sentinel',baseUrl:'https://test.invalid/path',model:'sample'}}})""")
    def backup():
        with opts.expect_download() as d:
            opts.get_by_text("下载 JSON 备份").click()
        raw=d.value.path().read_text(encoding='utf-8-sig')
        assert 'test-sentinel' not in raw and 'test.invalid' not in raw
        return json.loads(raw)
    saved=backup()
    assert saved['schemaVersion']==2
    actions=[e['action'] for e in saved['learning']['events']]
    assert all(actions.count(a)==1 for a in ['again','good','master','unmaster']),actions
    def upload(payload):
        opts.locator('input[type=file]').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps(payload).encode()})
    upload(dict(saved,knownWords=[False]))
    opts.get_by_text('备份数据不完整或无效',exact=False).wait_for()
    assert not opts.get_by_text("合并并恢复").count()
    incoming=dict(saved,knownWords=['test'],settings={**saved['settings'],'theme':'dark'},
                  savedWords=[],learning={'events':[],'exposures':[]})
    upload(incoming)
    opts.get_by_text("合并并恢复").click()
    opts.get_by_text('备份恢复成功').wait_for()
    restored=backup()
    assert 'test' in restored['knownWords'] and restored['settings']['theme']=='dark'
    assert len(restored['learning']['events'])==len(actions)
    upload(saved)
    opts.get_by_label('覆盖本机收藏、熟词表和学习记录').check()
    opts.get_by_text("确认覆盖").click()
    opts.get_by_text("确认覆盖").wait_for(state='hidden')
    restored=backup()
    assert not restored['knownWords'] and len(restored['savedWords'])==1
    assert len(restored['learning']['events'])==len(actions)
    assert (opts.evaluate('chrome.storage.local.get(null)'))['tubelex_settings_v1']['ai']['apiKey']=='test-sentinel'
    print('merge, replace, invalid data rejection, connection settings OK')
    ctx.close()
    ctx=p.chromium.launch_persistent_context(tmp,headless=True,channel='msedge' if target=='edge' else 'chromium',args=args,timeout=15000)
    ctx.set_default_timeout(8000)
    opts=create()
    opts.goto(base+'/options.html#backup')
    restarted=backup()
    assert restored['learning']==restarted['learning']
    assert restored['savedWords']==restarted['savedWords']
    print('restart OK')
    # Simulate a past review using the supported restore flow, without changing system time.
    from datetime import datetime, timedelta
    earlier=json.loads(json.dumps(saved))
    for row in earlier['learning']['events']:
        row['at']=int((datetime.fromtimestamp(row['at']/1000)-timedelta(days=2)).timestamp()*1000)
    upload(earlier)
    opts.get_by_label('覆盖本机收藏、熟词表和学习记录').check()
    opts.get_by_text('确认覆盖').click()
    opts.get_by_text('确认覆盖').wait_for(state='hidden')
    page=create()
    page.route('https://www.youtube.com/**',handle)
    page.goto('https://www.youtube.com/watch?v=short')
    panel=page.locator('#tubelex-sidebar-host')
    panel.locator('[data-row]').first.wait_for()
    page.wait_for_function("document.querySelector('video').duration>7200")
    page.evaluate("document.querySelector('video').currentTime=1.6")
    player=page.locator('#tubelex-floating-host')
    player.locator('.tl-pill[data-review=true]').first.hover()
    reveal=player.get_by_text('今日复习 · 回忆后查看释义')
    reveal.wait_for()
    assert '弄明白' not in player.locator('div').first.text_content()
    reveal.click()
    player.get_by_text('记得',exact=True).click()
    player.get_by_text('记得',exact=True).wait_for(state='hidden')
    graded=backup()
    assert len(graded['learning']['events'])==len(actions)+1
    print('natural review OK')
    print('errors',errors)
    assert not errors,errors
    ctx.close()
