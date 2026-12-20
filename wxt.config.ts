import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  publicDir: 'src/public',
  manifest: {
    name: 'TubeLex - YouTube / B 站英语生词伴学',
    description:
      '自动提取 YouTube 和 B 站英文字幕生词：看前速刷预习，看时侧栏时间轴与播放器悬浮条双联动连续展示，离线词典零配置开箱即用。',
    version: '0.1.0',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    permissions: ['storage'],
    host_permissions: [
      'https://www.youtube.com/*',
      'https://www.bilibili.com/*',
      'https://dict.youdao.com/*',
      'https://api.dictionaryapi.dev/*',
    ],
    optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    web_accessible_resources: [
      {
        resources: ['data/ecdict.compact.json.gz', 'youtube-main-bridge.js'],
        matches: ['https://www.youtube.com/*'],
      },
      {
        resources: ['data/ecdict.compact.json.gz'],
        matches: ['https://www.bilibili.com/*'],
      },
    ],
    action: {
      default_title: 'TubeLex - YouTube / B 站英语生词伴学',
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
  },
});
