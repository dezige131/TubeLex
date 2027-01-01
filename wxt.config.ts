import { defineConfig } from 'wxt';

const aiHosts = ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'];

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  publicDir: 'src/public',
  manifest: ({ manifestVersion }) => ({
    name: 'TubeLex - YouTube 英语生词伴学',
    description:
      '自动提取 YouTube 英文字幕生词：看前速刷预习，看时侧栏时间轴与播放器悬浮条双联动连续展示，离线词典零配置开箱即用。',
    version: '0.7.0',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    permissions: ['storage'],
    host_permissions: [
      'https://www.youtube.com/*',
      'https://dict.youdao.com/*',
      'https://api.dictionaryapi.dev/*',
    ],
    ...(manifestVersion === 2 ? { optional_permissions: aiHosts } : { optional_host_permissions: aiHosts }),
    web_accessible_resources: [
      {
        resources: ['data/ecdict.compact.json.gz', 'youtube-main-bridge.js'],
        matches: ['https://www.youtube.com/*'],
      },
    ],
    action: {
      default_title: 'TubeLex - YouTube 英语生词伴学',
    },
    options_ui: {
      page: 'options.html',
      open_in_tab: true,
    },
  }),
});
